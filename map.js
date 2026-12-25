/* The site as one floor plan you scroll through, continuously, like a page.
   Home sits in the middle with the experiences on a slowly turning orbit round it, joined by one
   hallway (out along a spoke, round the orbit, back in) that loops, so you can keep scrolling forever. Scrolling, swiping or the arrow keys glide the camera along it at whatever speed you scroll. Stop just short of a room and it eases square; stop mid-hallway and it stays.
   The Map button pulls back to show the whole plan; click a room to go there.
   Rooms are sized by CSS (style.css); this file places them and moves the camera. */
(() => {
  const map = document.querySelector('.map'), world = document.getElementById('world');
  if (!map || !world) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const phone = () => innerWidth <= 820;
  const stations = [...world.querySelectorAll('.station')];
  const byPlace = Object.fromEntries(stations.map((s) => [s.dataset.place, s]));
  // Rooms are grouped by kind, not by date: the orbit, the room bar and the list all use this order.
  const STEPS = ['now', 'xlerobot', 'rover', 'nist', 'huibin', 'nycu', 'papers', 'theater', 'rust', 'contact'].filter((p) => byPlace[p]);
  const GROUP = { xlerobot: 'Robots', rover: 'Robots', nist: 'AI & vision', huibin: 'AI & vision', nycu: 'AI & vision', papers: 'Papers', theater: 'Also', rust: 'Also', contact: 'Also' };
  const placeLinks = [...document.querySelectorAll('.places a[data-go]')];
  const NAME = Object.fromEntries(placeLinks.map((a) => [a.dataset.go, a.querySelector('b').textContent]));
  const WHEN = Object.fromEntries(stations.map((st) => [st.dataset.place, st.querySelector('.st-tag span')?.textContent || '']));
  const svg = document.getElementById('route');
  const LABEL = { ...NAME, now: 'Home' };
  const setView = (v) => { try { localStorage.setItem('view', v); } catch {} location.replace(location.pathname + location.hash); };
  const ICON = {
    map: '<svg class="ic ic-map" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 6V2h4"/><path d="M10 2h4v4"/><path d="M14 10v4h-4"/><path d="M6 14H2v-4"/></svg>',
    list: '<svg class="ic ic-list" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4h12"/><path d="M2 8h12"/><path d="M2 12h12"/></svg>',
  };
  // the highlight in the room bar: one element that glides to the room you're in (or heading to)
  function glider(strip) {
    const g = document.createElement('i');
    g.className = 'tour-glide'; g.setAttribute('aria-hidden', 'true'); strip.prepend(g);
    let on = null;
    const put = () => { g.style.opacity = on ? 1 : 0; if (on) { g.style.width = on.offsetWidth + 'px'; g.style.transform = `translateX(${on.offsetLeft}px)`; } };
    new ResizeObserver(put).observe(strip); document.fonts?.ready.then(put);
    return (chip) => { on = chip || null; put(); };
  }
  const viewBtn = (cls, html, label, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.innerHTML = html; b.setAttribute('aria-label', label); b.addEventListener('click', fn); return b; };

  // each room's headline number, shown beside its name on the whole map; and a plain face
  // (group + title) the whole map shows instead of painting the room's full contents
  for (const st of stations) {
    const face = document.createElement('div');
    face.className = 'st-face'; face.setAttribute('aria-hidden', 'true');
    face.innerHTML = '<b></b><span></span>';
    face.firstChild.textContent = GROUP[st.dataset.place] || 'Home';
    const h = st.querySelector('h1, h2, h3')?.cloneNode(true);
    h?.querySelectorAll('br').forEach((br) => br.replaceWith(' '));
    face.lastChild.textContent = (h?.textContent || '').replace(/\s+/g, ' ').trim();
    st.append(face);
    const b = st.querySelector('.stat b'), sp = b?.nextElementSibling;
    if (!b) continue;
    const k = document.createElement('p');
    k.className = 'st-key'; k.setAttribute('aria-hidden', 'true');
    k.innerHTML = '<b></b><span></span>';
    k.firstChild.textContent = b.textContent.replace(/\s+/g, ' ');
    if (sp) k.lastChild.textContent = sp.textContent.replace(/\s+/g, ' ');
    st.append(k);
  }

  /* ---------- list view: the same rooms as one ordinary scrolling page ---------- */
  if (document.documentElement.classList.contains('list')) {
    STEPS.forEach((pl, i) => { byPlace[pl].style.order = i; });
    const bar = document.createElement('nav');
    bar.className = 'tour'; bar.setAttribute('aria-label', 'Rooms');
    const strip = document.createElement('div'); strip.className = 'tour-rooms';
    const chips = {};
    for (const pl of STEPS) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'tour-room'; b.dataset.room = pl;
      const t = document.createElement('b'); t.textContent = LABEL[pl] || pl; b.append(t);
      b.addEventListener('click', () => byPlace[pl].scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' }));
      strip.append(b); chips[pl] = b;
    }
    bar.append(strip, viewBtn('tour-map', ICON.map + '<span>Map view</span>', 'Switch to the map view', () => setView('map')));
    document.body.append(bar);
    const glideBar = glider(strip);
    document.getElementById('maphint')?.remove();
    const vis = new Set();
    let cur = null;
    const io = new IntersectionObserver((es) => {
      for (const e of es) { e.target.classList.toggle('near', e.isIntersecting); e.isIntersecting ? vis.add(e.target.dataset.place) : vis.delete(e.target.dataset.place); }
      dispatchEvent(new CustomEvent('map:near', { detail: { near: [...vis] } }));
    }, { rootMargin: '200px 0px' });
    const mid = new IntersectionObserver((es) => {
      for (const e of es) if (e.isIntersecting) {
        const pl = e.target.dataset.place;
        if (pl === cur) continue;
        chips[cur]?.removeAttribute('aria-current'); cur = pl; chips[pl].setAttribute('aria-current', 'location'); glideBar(chips[pl]);
        stations.forEach((st) => st.classList.toggle('here', st === e.target));
        dispatchEvent(new CustomEvent('map:here', { detail: { place: pl } }));
        if (strip.scrollWidth > strip.clientWidth) strip.scrollTo({ left: chips[pl].offsetLeft - (strip.clientWidth - chips[pl].offsetWidth) / 2, behavior: 'smooth' });
      }
    }, { rootMargin: '-45% 0px -45% 0px' });
    stations.forEach((st) => { io.observe(st); mid.observe(st); });
    document.addEventListener('click', (e) => {   // in-page links to a room scroll to it
      const g = e.target.closest('[data-go]');
      if (!g || !byPlace[g.dataset.go]) return;
      e.preventDefault(); byPlace[g.dataset.go].scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    });
    return;
  }
  document.getElementById('bot')?.remove();
  let hint = document.getElementById('maphint');
  if (!hint) {
    hint = document.createElement('div');
    hint.id = 'maphint'; hint.className = 'ridehint'; hint.setAttribute('aria-hidden', 'true');
    document.body.append(hint);
  }
  // the dot grid: one screen-sized layer that slides with the camera (no repaint while you scroll)
  const floor = document.createElement('div');
  floor.className = 'floor'; floor.setAttribute('aria-hidden', 'true');
  map.prepend(floor);
  // a corner readout of where the camera is (only rewritten when the numbers change)
  const hud = document.createElement('div');
  hud.className = 'hud-read'; hud.setAttribute('aria-hidden', 'true');
  document.body.append(hud);
  let hudTxt = '';
  function readout() {
    const v = view(), cx = ((innerWidth / 2 - x) / s) | 0, cy = (((v.t + v.b) / 2 - y) / s) | 0;
    const t = `X ${String(cx).padStart(5, '0')}  Y ${String(cy).padStart(5, '0')}  Z ${s.toFixed(2)}`;
    if (t !== hudTxt) { hudTxt = t; hud.textContent = t; }
  }

  let x = 0, y = 0, s = 1, minS = 0.1, maxS = 2, S = 1;   // camera; S is the zoom you read at
  let WW = 0, WH = 0, R = {};                             // world size and room rectangles (world px)
  let PATH = [], ROOMS = [], LEN = 0;                      // the hallway the camera follows; each room's stretch of it [a, b]
  let mode = 'path';                                       // 'path': scrolling along the hallway; 'free': looking at the map
  let p = 0, target = 0, tau = 90, tween = null;           // where you are along the hallway (world px), and where you're heading

  /* ---------- geometry ---------- */
  let G = { gx: 32, top: 94, bot: 96 };   // the frame's gutters, from the CSS variables
  function measure() {
    const cs = getComputedStyle(document.documentElement), num = (k, d) => parseFloat(cs.getPropertyValue(k)) || d;
    G = { gx: num('--gx', 32), top: num('--top', 94), bot: num('--bot', 96) };
    fitContents();
    S = Math.min(1, (innerWidth - 2 * G.gx) / (stations[0].offsetWidth || 1));
    layout();
    minS = Math.min(0.5, overview().s * 0.8);
    maxS = phone() ? 2.2 : 1.8;
    drawRoute();
  }
  function view() {   // the frame: between the header and the bottom bar
    return { l: 0, t: G.top, r: innerWidth, b: innerHeight - G.bot };
  }
  // A room is one screen. If its contents would spill out, shrink them (--k) until they fit;
  // past a floor, where the words would get too small, let the room grow taller instead and scroll through it.
  function fitContents() {
    const lowest = innerHeight < 500 ? 0.9 : phone() ? 0.92 : 0.8;
    for (const st of stations) {
      const inn = st.querySelector('.st-in');
      if (!inn) continue;
      st.style.height = '';
      const fits = (k) => {
        inn.style.setProperty('--k', k);
        return inn.scrollHeight <= inn.clientHeight && inn.scrollWidth <= inn.clientWidth;
      };
      if (fits(1)) continue;
      let lo = lowest, hi = 1;
      if (!fits(lo)) {   // grow the room until everything is inside its frame (re-measure: growing can reflow)
        if (phone()) lo = 1;   // it scrolls anyway: no need to shrink the words too
        inn.style.setProperty('--k', lo);
        for (let i = 0; i < 4 && inn.scrollHeight > inn.clientHeight + 1; i++)
          st.style.height = Math.ceil(st.offsetHeight + (inn.scrollHeight - inn.clientHeight) * lo + 2) + 'px';
        continue;
      }
      for (let i = 0; i < 7; i++) { const m = (lo + hi) / 2; if (fits(m)) lo = m; else hi = m; }
      inn.style.setProperty('--k', lo.toFixed(3));
    }
  }
  const clampS = (v) => Math.max(minS, Math.min(maxS, v));
  const clampP = (q) => q;   // the hallway is a loop: there is no end to clamp to
  const wrap = (q) => (LEN ? ((q % LEN) + LEN) % LEN : 0);
  const toWorld = (cx, cy) => [(cx - x) / s, (cy - y) / s];
  window.mapAt = toWorld;
  const screenH = () => (view().b - view().t) / S;              // a screen's height, in world px
  const inOff = (r) => Math.min(r.h, screenH()) / 2;            // room top -> camera centre on arrival
  const outY = (r) => (r.h <= screenH() + 1 ? r.y + r.h / 2 : r.y + r.h - screenH() / 2);   // camera centre on leaving

  // Home sits in the middle; the experiences sit on an orbit round it, in STEPS order, and the orbit
  // slowly turns. One hallway loops through it all: out from Home along a spoke, round the orbit
  // room by room, and back in along a spoke, so scrolling never runs out.
  // The orbit is wide enough that rooms never touch, whatever angle it has turned to.
  const HUB = STEPS[0], ORBIT = STEPS.slice(1);
  let C = [0, 0], RAD = 0, TH = [], BASE = {}, SEGS = [], HALLS = [], phi = 0;
  const OMEGA = reduce ? 0 : (Math.PI * 2) / 200000;   // radians per ms: one slow turn every 200 s, on the whole map
  function layout() {
    const narrow = phone(), GX = narrow ? 110 : 200, GY = narrow ? 110 : 170, PAD = narrow ? 260 : 400;
    const size = (pl) => ({ w: byPlace[pl].offsetWidth, h: byPlace[pl].offsetHeight });
    const hub = size(HUB), rs = ORBIT.map(size), M = rs.length;
    const mw = Math.max(...rs.map((r) => r.w)), mh = Math.max(...rs.map((r) => r.h));
    // two neighbours a chord apart clear each other at any angle once the chord is this long
    RAD = Math.max(Math.hypot(mw + GX, mh + GY) / (2 * Math.sin(Math.PI / M)), Math.hypot((hub.w + mw) / 2 + GX, (hub.h + mh) / 2 + GY));
    TH = ORBIT.map((_, k) => Math.PI / 2 + (k * 2 * Math.PI) / M);   // the first one straight below Home, then clockwise
    C = [PAD + RAD + mw / 2, PAD + RAD + mh / 2];
    WW = 2 * C[0]; WH = 2 * C[1];
    world.style.width = WW + 'px'; world.style.height = WH + 'px';
    BASE = { [HUB]: { x: C[0] - hub.w / 2, y: C[1] - hub.h / 2, ...hub } };
    ORBIT.forEach((pl, k) => { const r = rs[k]; BASE[pl] = { x: C[0] + RAD * Math.cos(TH[k]) - r.w / 2, y: C[1] + RAD * Math.sin(TH[k]) - r.h / 2, ...r }; });
    for (const pl in BASE) { byPlace[pl].style.left = BASE[pl].x + 'px'; byPlace[pl].style.top = BASE[pl].y + 'px'; }
    R = Object.fromEntries(Object.entries(BASE).map(([k, r]) => [k, { ...r }]));
    // The hallway, as pieces whose shape follows the orbit: fn(t, angle) -> world point
    const io = (r) => [r.h <= screenH() + 1 ? 0 : screenH() / 2 - r.h / 2, r.h <= screenH() + 1 ? 0 : r.h / 2 - screenH() / 2];   // in / out, from the centre
    const ctr = (k, a) => [C[0] + RAD * Math.cos(TH[k] + a), C[1] + RAD * Math.sin(TH[k] + a)];
    const lerp = (P, Q, t) => [P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t];
    const [hi, ho] = io(hub), hubIn = [C[0], C[1] + hi], hubOut = [C[0], C[1] + ho];
    SEGS = []; ROOMS = []; HALLS = [];
    const seg = (o) => { const pts = []; for (let j = 0; j <= 24; j++) pts.push(o.fn(j / 24, 0)); o.L = Math.max(0.001, pts.reduce((L, q, j) => (j ? L + Math.hypot(q[0] - pts[j - 1][0], q[1] - pts[j - 1][1]) : 0), 0)); SEGS.push(o); return o; };
    const room = (pl, fn) => seg({ room: pl, fn });
    const hall = (from, to, fn, kind) => { const o = seg({ hall: HALLS.length, from, to, kind, fn }); HALLS.push(o); return o; };
    room(HUB, (t) => lerp(hubIn, hubOut, t));
    hall(HUB, ORBIT[0], (t, a) => { const c = ctr(0, a); return lerp(hubOut, [c[0], c[1] + io(rs[0])[0]], t); }, 'spoke');
    ORBIT.forEach((pl, k) => {
      const [i0, o0] = io(rs[k]);
      room(pl, (t, a) => { const c = ctr(k, a); return [c[0], c[1] + i0 + (o0 - i0) * t]; });
      if (k + 1 < M) {
        const i1 = io(rs[k + 1])[0], d = TH[k + 1] - TH[k];
        hall(pl, ORBIT[k + 1], (t, a) => { const th = TH[k] + a + d * t; return [C[0] + RAD * Math.cos(th), C[1] + RAD * Math.sin(th) + o0 + (i1 - o0) * t]; }, 'arc');
      }
    });
    hall(ORBIT[M - 1], HUB, (t, a) => { const c = ctr(M - 1, a); return lerp([c[0], c[1] + io(rs[M - 1])[1]], hubIn, t); }, 'spoke');
    LEN = 0;
    for (const o of SEGS) { o.a = LEN; LEN += o.L; o.b = LEN; if (o.room) ROOMS.push({ place: o.room, a: o.a, b: o.b }); }
    orbit(phi);
  }
  function segAt(w) { for (const o of SEGS) if (w < o.b) return o; return SEGS[SEGS.length - 1]; }
  function pointAt(w, a = phi) { const o = segAt(w); return o.fn(Math.max(0, Math.min(1, (w - o.a) / o.L)), a); }
  function nearestP(wx, wy) {   // the point on the hallway closest to a world point
    let best = 0, bd = Infinity;
    for (const o of SEGS) for (let j = 0; j <= 24; j++) {
      const q = o.fn(j / 24, phi), d = Math.hypot(q[0] - wx, q[1] - wy);
      if (d < bd) { bd = d; best = o.a + (o.L * j) / 24; }
    }
    return best;
  }
  // Turn the orbit to angle a: move each experience (Home stays put), its hallways and labels.
  let ringEl = null, labels = [];
  function orbit(a) {
    phi = a;
    const cs = Math.cos(a), sn = Math.sin(a);
    const rot = (q) => [C[0] + (q[0] - C[0]) * cs - (q[1] - C[1]) * sn, C[1] + (q[0] - C[0]) * sn + (q[1] - C[1]) * cs];
    for (const pl of ORBIT) {
      const b = BASE[pl], [cx, cy] = rot([b.x + b.w / 2, b.y + b.h / 2]), r = R[pl];
      r.x = cx - b.w / 2; r.y = cy - b.h / 2;
      byPlace[pl].style.transform = `translate3d(${(r.x - b.x).toFixed(2)}px,${(r.y - b.y).toFixed(2)}px,0)`;
    }
    if (ringEl) ringEl.style.transform = `rotate(${a}rad)`;
    for (const l of labels) { const [lx, ly] = rot(l.at); l.el.style.transform = `translate3d(${(lx - l.at[0]).toFixed(2)}px,${(ly - l.at[1]).toFixed(2)}px,0)`; }
  }
  function zoomFor(w) {   // in a hallway the camera eases back far enough to see both rooms, most at the halfway point
    const o = segAt(w);
    if (!o.hall && o.hall !== 0) return S;
    const A = R[o.from], B = R[o.to], P0 = o.fn(0, phi), P1 = o.fn(1, phi), v = view();
    const mid = Math.min((v.r - v.l) / (Math.abs(P1[0] - P0[0]) + (A.w + B.w) / 2), (v.b - v.t) / (Math.abs(P1[1] - P0[1]) + (A.h + B.h) / 2)) * 0.96;
    const g = Math.sin((Math.PI * (w - o.a)) / o.L) ** 2;
    return S * Math.pow(Math.max(0.34, Math.min(S, mid)) / S, g);
  }
  function cam(q, a = phi) {   // the camera for a point along the hallway (a: the orbit's angle)
    const w = wrap(q), [wx, wy] = pointAt(w, a), v = view(), z = zoomFor(w);
    return { s: z, x: innerWidth / 2 - wx * z, y: (v.t + v.b) / 2 - wy * z };
  }
  function overview() {
    const v = view(), m = 24;
    const ns = Math.min((v.r - v.l - 2 * m) / WW, (v.b - v.t - 2 * m) / WH);
    return { s: ns, x: v.l + (v.r - v.l - WW * ns) / 2, y: v.t + (v.b - v.t - WH * ns) / 2 };
  }
  function bound() {   // keep the screen centre over the world
    const v = view(), cx = (v.l + v.r) / 2, cy = (v.t + v.b) / 2;
    x = Math.min(cx, Math.max(cx - WW * s, x));
    y = Math.min(cy, Math.max(cy - WH * s, y));
  }

  /* ---------- camera ---------- */
  const ROOMY = 0.42;   // zoomed in past this you are "in" a room
  let raf = 0, fs = 0;
  function apply(fx, fy) {
    bound();
    if (fx === undefined) { fx = x; fy = y; }
    world.style.transform = `translate3d(${x}px,${y}px,0) scale(${s})`;
    zoomVar(false);
    readout();
    const c = 120 * (fs && Math.abs(Math.log(s / fs)) <= 0.03 ? fs : s);
    if (!fs || Math.abs(Math.log(s / fs)) > 0.03) { fs = s; floor.style.backgroundSize = `${c}px ${c}px,${c / 5}px ${c / 5}px,${c}px ${c}px,${c}px ${c}px`; }
    floor.style.transform = `translate3d(${(((fx + 300) % c) + c) % c}px,${(((fy + 300) % c) + c) % c}px,0)`;
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; sense(); });
  }
  let zs = 0;
  function zoomVar(force) {   // restyling every label costs a few ms, so only do it when the zoom has really changed
    if (!force && zs && Math.abs(Math.log(s / zs)) < 0.18) return;
    zs = s;
    world.style.setProperty('--s', s.toFixed(2));
    world.classList.toggle('far', s < ROOMY);
  }
  function place() {   // put the camera where p says
    const c = cam(p), c0 = cam(p, 0);
    x = c.x; y = c.y; s = c.s;
    apply(c0.x, c0.y); hallFill(); progress();   // the floor moves only when you do, not with the orbit
  }

  // Scrolling along the hallway: p eases toward target (smooth wheel, coasting after a swipe),
  // or follows a tween when you jump somewhere (a link, the tour bar).
  let loop = 0, last = 0, held = false, wheelAt = 0, snapped = true;
  const ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
  function kick() { if (!loop) { last = performance.now(); loop = requestAnimationFrame(tick); } }
  function tick(now) {
    loop = 0;
    const dt = Math.min(50, now - last); last = now;
    let done = null;
    if (tween) {
      const k = Math.min(1, (now - tween.t0) / tween.dur);
      p = tween.from + (tween.to - tween.from) * ease(k);
      if (tween.pl && k > 0.5) { arrive(tween.pl); tween.pl = null; }   // as the room comes into view
      if (k >= 1) { p = target = tween.to; done = tween.done; tween = null; }
    } else {
      const d = target - p;
      p = Math.abs(d) < 0.3 ? target : p + d * (1 - Math.exp(-dt / tau));
    }
    place();
    done?.();
    if (loop) return;   // something in done() already asked for the next frame
    if (tween || p !== target) loop = requestAnimationFrame(tick);
    else rest();
  }
  // Just stopped. Near a room's edge, ease it square; in the middle of a hallway, stay put.
  const SNAP = 0.24;
  function snapFor(q) {
    const w = wrap(q);
    for (let i = 0; i < ROOMS.length; i++) {
      const a = ROOMS[i].b, b = i + 1 < ROOMS.length ? ROOMS[i + 1].a : LEN;
      if (w > a + 0.5 && w < b - 0.5) { const f = (w - a) / (b - a); return q + (f < SNAP ? a : f > 1 - SNAP ? b : w) - w; }
    }
    return q;
  }
  function rest() {
    if (mode !== 'path' || held || loop || tween || performance.now() - wheelAt < 150) return;
    if (!snapped) {
      snapped = true;
      const q = snapFor(p);
      if (Math.abs(q - p) > 0.5) { target = q; tau = 140; kick(); return; }
    }
    settle();
  }
  // Scrolling never takes you to another room (the room bar does that); it only moves you through
  // a room that's taller than the screen.
  function stretch() {
    const w = wrap(p), base = p - w, r = ROOMS.find((q) => w >= q.a - 1 && w <= q.b + 1);
    return r && r.b - r.a > 1 ? [base + r.a, base + r.b] : null;
  }
  function nudge(d, t = 90) {   // scroll by d (world px), inside the room
    const st = stretch();
    if (!st || mode !== 'path') return;
    stopFly(); tween = null; tau = t;
    target = Math.max(st[0], Math.min(st[1], target + d));
    kick();
  }
  function arrive() {}   // rooms simply appear: no rise-in
  function glideTo(q, done, pl) {   // a jump: glide there, passing through whatever is between
    stopFly(); snapped = true;
    let d = wrap(q - p); if (d > LEN / 2) d -= LEN; q = p + d;   // the short way round
    if (reduce || Math.abs(q - p) < 0.5) { tween = null; p = target = q; place(); settle(); done?.(); return; }
    tween = { from: p, to: q, pl, t0: performance.now(), dur: Math.min(2200, 700 + Math.abs(q - p) * S * 0.22), done: () => { settle(); done?.(); } };
    target = q; kick();
  }
  function stopPath() { tween = null; target = p; cancelAnimationFrame(loop); loop = 0; }

  // Flights in and out of the whole-map view (free camera, with zoom)
  let anim = 0, glide = 0;
  function stopFly() { cancelAnimationFrame(anim); anim = 0; cancelAnimationFrame(glide); glide = 0; }
  function flyTo(t, done, ms) {
    stopFly(); stopPath();
    const v = view(), cx = (v.l + v.r) / 2, cy = (v.t + v.b) / 2;
    const T = typeof t === 'function' ? t : () => t;   // a function: aim at a room that is moving
    t = T();
    const a = { x, y, s };
    const ca = [(cx - a.x) / a.s, (cy - a.y) / a.s];
    let cb = [(cx - t.x) / t.s, (cy - t.y) / t.s];
    const d = Math.hypot(cb[0] - ca[0], cb[1] - ca[1]);
    const end = () => { anim = 0; zoomVar(true); if (done) done(); else settle(); };
    if (reduce || d < 1 && Math.abs(t.s - a.s) < 0.001) { x = t.x; y = t.y; s = t.s; apply(); end(); return; }
    const dip = Math.min(a.s, t.s, (v.r - v.l) / (d + 900));   // long trips pull back so you see where you're going
    let lt = Math.log(t.s);
    const la = Math.log(a.s), lm = Math.min((la + lt) / 2, 2 * Math.log(dip) - (la + lt) / 2);
    const dur = ms || Math.min(1900, 700 + d * 0.3), t0 = performance.now();
    const stepF = (now) => {
      const k = Math.min(1, (now - t0) / dur), e = ease(k);
      t = T(); cb = [(cx - t.x) / t.s, (cy - t.y) / t.s]; lt = Math.log(t.s);
      s = Math.exp((1 - e) * (1 - e) * la + 2 * e * (1 - e) * lm + e * e * lt);
      const wx = ca[0] + (cb[0] - ca[0]) * e, wy = ca[1] + (cb[1] - ca[1]) * e;
      x = cx - wx * s; y = cy - wy * s;
      if (k === 1) { x = t.x; y = t.y; s = t.s; }
      apply();
      if (k < 1) anim = requestAnimationFrame(stepF); else end();
    };
    anim = requestAnimationFrame(stepF);
  }
  let landing = false;   // flying back onto the hallway: scrolling waits until it lands
  function toFree() {
    if (m3) { open3d(); return; }
    landing = false;
    if (mode === 'free') return;
    stopPath(); mode = 'free'; chrome(); startSpin();
  }
  function toPath(q, done) {   // fly back down onto the hallway at q
    q = clampP(q); landing = true;
    flyTo(() => cam(q), () => { landing = false; mode = 'path'; p = target = q; snapped = true; place(); settle(); chrome(); done?.(); });
  }
  function backToPath() {   // from wherever the free camera is looking
    const v = view(), [wx, wy] = toWorld(innerWidth / 2, (v.t + v.b) / 2);
    toPath(nearestP(wx, wy));
  }
  function zoomAt(cx, cy, f) {
    const ns = clampS(s * f);
    x = cx - ((cx - x) * ns) / s; y = cy - ((cy - y) * ns) / s; s = ns;
    apply();
  }

  /* ---------- where am I ---------- */
  let here = null, nearKey = '';
  function sense() {
    const v = view(), va = (v.r - v.l) * (v.b - v.t);
    let best = null, ba = 0;
    const near = [];
    for (const st of stations) {
      const r = R[st.dataset.place];
      if (!r) continue;
      const l = r.x * s + x, t = r.y * s + y, w = r.w * s, h = r.h * s;
      const iw = Math.min(innerWidth, l + w) - Math.max(0, l), ih = Math.min(innerHeight, t + h) - Math.max(0, t);
      const on = iw > 0 && ih > 0;
      if (st.classList.contains('near') !== on) st.classList.toggle('near', on);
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
      const pl = here?.dataset.place;
      placeLinks.forEach((a) => (a.dataset.go === pl ? a.setAttribute('aria-current', 'location') : a.removeAttribute('aria-current')));
      if (pl) dispatchEvent(new CustomEvent('map:here', { detail: { place: pl } }));
      chrome();
    }
  }
  const inRoom = () => {
    if (!here && s >= ROOMY && R.now) sense();
    return here && s >= ROOMY ? here.dataset.place : null;
  };
  function settle() {   // remember the room in the address bar (hopping between rooms adds no history entries)
    zoomVar(true);
    sense();
    if (document.querySelector('dialog[open]') || location.hash.startsWith('#more-')) return;
    const h = here ? '#' + here.id : '';
    if (location.hash !== h) history.replaceState(history.state, '', h || location.pathname + location.search);
  }

  /* ---------- the whole map, in 3D (map3d.js) ----------
     Loaded once the page is idle. It covers the page while it is open; the page's own camera waits at
     the room you're heading for, and the room's visuals pause (the 'far' class). Without WebGL the
     flat map in this file is used instead. */
  let m3 = null, m3load = null;
  function load3d() {
    return (m3load ||= import('./map3d.js?v=14').then((m) => {
      m3 = m.create({
        rooms: STEPS.map((pl) => {
          const st = byPlace[pl], face = st.querySelector('.st-face span'), b = st.querySelector('.st-key b'), sp = st.querySelector('.st-key span');
          return { place: pl, short: st.dataset.short, name: LABEL[pl] || pl, when: WHEN[pl], group: GROUP[pl] || 'Home', title: face.textContent, stat: b ? `${b.textContent} ${sp.textContent}` : '' };
        }),
        onPick: (pl) => go(pl),
        onHover: (pl) => { for (const k in chips) chips[k].classList.toggle('hot', k === pl); },
      });
      dispatchEvent(new CustomEvent('map:3d', { detail: m3 }));
      return m3;
    }).catch(() => null));
  }
  const root = document.documentElement;
  function open3d() {
    if (mode === 'three') return;
    const from = inRoom() || lastPlace;
    stopFly(); stopPath(); held = false; pts.clear(); drag = pinch = null; map.classList.remove('dragging');
    lastPlace = from; mode = 'three'; heading = null; chrome();
    world.inert = true;
    m3.open(from, () => {
      if (mode !== 'three') return;
      root.classList.add('m3-open'); world.classList.add('far');
      if (history.state?.room) history.back();   // came in from the map: step back onto that entry
      else history.replaceState(null, '', location.pathname + location.search);
    });
  }
  // Going into a room from the map is one step in the browser's history, so its Back button (or a
  // swipe) returns to the map instead of leaving the site.
  addEventListener('popstate', () => {
    if (booting || location.hash.startsWith('#more-')) return;
    if (location.hash.length < 2) { if (mode === 'path') { document.querySelector('dialog[open]')?.close(); go('all'); } return; }
    const st = document.querySelector(location.hash)?.closest('.station');
    if (st) go(st.dataset.place);
  });
  let diving = false;
  function enter3d(pl, then) {
    if (booting) { endBoot(pl); then?.(); return; }
    if (diving) return;
    diving = true; heading = pl; chrome(); dispatchEvent(new Event('map:up'));
    m3.enter(pl, () => {
      const h = '#' + byPlace[pl].id;
      if (location.hash !== h) history.pushState({ room: 1 }, '', h);
      land(pl);
    }, () => { diving = false; dispatchEvent(new Event('map:closed')); then?.(); });
  }
  function land(pl) {   // show the page again, at a room
    mode = 'path'; p = target = ROOMS[STEPS.indexOf(pl)].a; snapped = true;
    root.classList.remove('m3-open'); world.inert = false;
    place(); zoomVar(true); here?.classList.remove('here'); here = null; heading = null; settle(); chrome();
  }
  // Opening the site without a room in the link: straight onto the map. The rooms stay hidden while it
  // loads; without WebGL, on a very slow connection, or if a room is picked first, the page shows instead.
  let booting = false;
  function boot3d() {
    booting = true; mode = 'three'; world.inert = true; world.classList.add('far'); chrome();
    const late = setTimeout(() => endBoot('now'), 8000);
    load3d().then((ok) => {
      clearTimeout(late);
      if (!booting) return;
      if (!ok) { endBoot('now'); return; }
      booting = false; root.classList.remove('m3-boot');
      m3.open('now', () => {}, true);
      if (said) said.textContent = 'Map of the site. Tab to a room and press Enter, or drive there.';
    });
  }
  function endBoot(pl) { if (booting) { dispatchEvent(new Event('map:up')); booting = false; root.classList.remove('m3-boot'); land(pl); } }
  addEventListener('load', () => (window.requestIdleCallback || ((f) => setTimeout(f, 1200)))(() => load3d(), { timeout: 4000 }));

  /* ---------- go somewhere ---------- */
  let heading = null;
  // From the keyboard, arriving in a room puts the focus on its title, so Tab goes on from there; the
  // room bar keeps the focus instead, to hop on. Every arrival is announced to screen readers.
  let byKey = false, focusOn = null;
  addEventListener('keydown', () => { byKey = true; }, true);
  addEventListener('pointerdown', () => { byKey = false; }, true);
  const said = document.getElementById('said'), titleOf = (pl) => byPlace[pl].querySelector('h1, h2, h3');
  function greet(pl) {
    const h = titleOf(pl), t = h.innerText.replace(/\s+/g, ' ').trim();
    if (said) said.textContent = t === LABEL[pl] || pl === 'now' ? `Home: ${t}` : `${LABEL[pl] || pl}: ${t}`;
    if (focusOn === pl && !world.inert) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
    focusOn = null;
  }
  addEventListener('map:here', (e) => { if (e.detail.place !== heading && heading) return; setTimeout(greet, 0, e.detail.place); });
  function go(pl, focusEl) {
    heading = null;
    focusOn = byKey && (!focusEl || focusEl === byPlace[pl]) && !document.activeElement?.closest?.('.tour') ? pl : null;
    if (focusOn && here === byPlace[pl] && mode === 'path') greet(pl);
    if (pl !== 'now') hideHint();
    if (pl === 'all') {
      load3d().then((ok) => { if (ok) open3d(); else { toFree(); flyTo(overview()); } });
      return;
    }
    const i = STEPS.indexOf(pl);
    if (i < 0) return;
    if (mode === 'three') { enter3d(pl, () => focusEl && focusEl !== byPlace[pl] && reveal(focusEl, true)); return; }
    if (focusEl && focusEl !== byPlace[pl]) { reveal(focusEl, true); return; }
    // fly straight there (no walking past the rooms in between)
    const q = p - wrap(p) + ROOMS[i].a;
    if (mode !== 'path' || Math.abs(wrap(p) - ROOMS[i].a) > 1) { heading = pl; toPath(q); chrome(); }
  }
  function reveal(el, flash) {   // bring something inside a room on screen
    const st = el.closest('.station');
    if (!st) return;
    const i = STEPS.indexOf(st.dataset.place), rm = ROOMS[i], r = R[rm.place];
    if (mode !== 'path') { toPath(rm.a, () => reveal(el, flash)); return; }
    const v = view(), b = el.getBoundingClientRect();
    if (b.top >= v.t + 20 && b.bottom <= v.b - 20 && b.left >= v.l && b.right <= v.r) { if (flash) pulse(el); return; }
    // with the camera at q in this room its centre is at r.y + inOff(r) + (q - rm.a)
    const wy = (b.top - y) / s, wb = (b.bottom - y) / s, half = screenH() / 2, m = 40 / S, c0 = r.y + inOff(r);
    let q = rm.a + Math.max(0, wb + m - (c0 + half));
    q = Math.min(q, rm.a + Math.max(0, wy - m - (c0 - half)));
    glideTo(Math.max(rm.a, Math.min(rm.b, q)), () => flash && pulse(el));
  }
  function pulse(el) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
  function mapGo(href) {
    if (href === '#map-all') { go('all'); return; }
    const el = document.querySelector(href);
    const st = el?.closest('.station');
    if (!st) return;
    if (mode !== 'three') history.replaceState(history.state, '', href);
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
    }
  });

  /* ---------- touch and drag: a swipe scrolls the hallway, and coasts like a page ---------- */
  const pts = new Map();
  let drag = null, pinch = null, swallow = false, lastPointer = 0;
  map.addEventListener('dragstart', (e) => e.preventDefault());
  map.addEventListener('pointerdown', (e) => {
    lastPointer = performance.now();
    if (e.button > 0) return;
    if (e.pointerType === 'mouse' && e.target.closest('.sheet')) return;   // drag a robot sheet to orbit it instead
    if (mode === 'path') { stopFly(); stopPath(); } else stopFly();       // a touch catches the page, as it would anywhere
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    held = true;
    if (pts.size === 1) drag = { st: stretch(), sx: e.clientX, sy: e.clientY, x0: x, y0: y, p0: p, moved: false, ax: 1, vx: 0, vy: 0, lt: e.timeStamp, lx: e.clientX, ly: e.clientY };
    if (pts.size === 2) startPinch();
  });
  function startPinch() {
    if (!m3) toFree();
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
      if (m3) { if (Math.hypot(a[0] - b[0], a[1] - b[1]) < pinch.d0 * 0.82) open3d(); return; }   // pinching in opens the map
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
      drag.moved = true; drag.ax = Math.abs(dx) > Math.abs(dy) ? 0 : 1;
      map.classList.add('dragging'); hideHint(); snapped = false;
      try { map.setPointerCapture(e.pointerId); } catch {}
    }
    const dt = Math.max(1, e.timeStamp - drag.lt);
    drag.vx = 0.8 * ((e.clientX - drag.lx) / dt) + 0.2 * drag.vx; drag.vy = 0.8 * ((e.clientY - drag.ly) / dt) + 0.2 * drag.vy;
    drag.lt = e.timeStamp; drag.lx = e.clientX; drag.ly = e.clientY;
    if (mode === 'path') {   // a swipe scrolls a tall room, and does nothing in one that fits
      const dd = drag.ax ? e.clientY - (drag.py ?? drag.sy) : e.clientX - (drag.px ?? drag.sx);
      drag.py = e.clientY; drag.px = e.clientX;
      if (drag.st) { p = target = Math.max(drag.st[0], Math.min(drag.st[1], p - dd / s)); place(); }
    }
    else { x = drag.x0 + dx; y = drag.y0 + dy; apply(); }
  });
  function up(e) {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (pts.size === 1 && pinch) {   // one finger left: keep panning from here
      pinch = null;
      const [q] = [...pts.values()];
      drag = { sx: q[0], sy: q[1], x0: x, y0: y, p0: p, moved: true, ax: 1, vx: 0, vy: 0, lt: e.timeStamp, lx: q[0], ly: q[1] };
      return;
    }
    if (pts.size) return;
    held = false;
    const wasPinch = !!pinch, d = drag;
    pinch = null; drag = null;
    map.classList.remove('dragging');
    if (d?.moved) { swallow = true; setTimeout(() => { swallow = false; }, 0); }
    const cap = (v) => Math.max(-6, Math.min(6, v));   // px per ms
    let vx = cap(d?.vx || 0), vy = cap(d?.vy || 0);
    if (reduce || !d || e.timeStamp - d.lt > 80) vx = vy = 0;
    if (mode === 'path') {
      if (!d?.moved) { rest(); return; }
      const dx = e.clientX - d.sx;
      if (!d.ax && Math.abs(dx) > 70) { step(dx < 0 ? 1 : -1); return; }   // a sideways swipe: the next room in the bar
      const v = d.ax ? vy : vx;
      if (d.st) { target = Math.max(d.st[0], Math.min(d.st[1], p - (v * 330) / s)); tau = 330; }   // coast, like a page
      kick();
      return;
    }
    if (s >= ROOMY) { backToPath(); return; }   // pinched back in: back onto the hallway
    if (!d?.moved && !wasPinch) return;
    vx *= 16; vy *= 16;
    const g = () => {
      vx *= 0.92; vy *= 0.92; x += vx; y += vy; apply();
      if (Math.hypot(vx, vy) > 0.4) glide = requestAnimationFrame(g); else { glide = 0; settle(); }
    };
    glide = requestAnimationFrame(g);
  }
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
  addEventListener('click', (e) => {
    if (swallow) { e.preventDefault(); e.stopPropagation(); swallow = false; return; }
    const st = e.target.closest?.('.station');
    if (st && s < ROOMY) { e.preventDefault(); e.stopPropagation(); go(st.dataset.place); }   // zoomed out: a click enters the room
  }, true);

  /* ---------- wheel / trackpad: scroll the hallway, as far and as fast as you like ---------- */
  let zoomEnd = 0, wheelEnd = 0;
  addEventListener('wheel', (e) => {
    if (!map.contains(e.target) || document.querySelector('dialog[open]')) return;
    e.preventDefault();
    hideHint();
    if (landing && anim) return;
    let dx = e.deltaX, dy = e.deltaY;
    if (e.deltaMode === 1) { dx *= 33; dy *= 33; }
    if (e.deltaMode === 2) { dx *= innerWidth; dy *= innerHeight; }
    if (e.ctrlKey || e.metaKey) {   // pinch on a trackpad, or ctrl + wheel: zoom (out to the map; back in, onto the hallway)
      if (m3) { if (dy > 0) open3d(); return; }
      toFree(); stopFly();
      zoomAt(e.clientX, e.clientY, Math.max(0.8, Math.min(1.25, Math.exp(-dy * 0.01))));
      clearTimeout(zoomEnd);
      zoomEnd = setTimeout(() => { if (mode === 'free' && s >= ROOMY) backToPath(); else settle(); }, 220);
      return;
    }
    if (mode === 'free' && s >= ROOMY) { if (!anim) backToPath(); return; }   // at reading zoom: back onto the hallway
    if (mode === 'free') {
      stopFly(); x -= dx; y -= dy; apply();
      clearTimeout(wheelEnd); wheelEnd = setTimeout(settle, 200);
      return;
    }
    if (e.shiftKey && !dx) { dx = dy; dy = 0; }
    const d = Math.abs(dy) >= Math.abs(dx) ? dy : dx;
    wheelAt = performance.now();
    nudge(d / s);   // a scroll moves the screen the same amount whether you're in a room or pulled back
    clearTimeout(wheelEnd); wheelEnd = setTimeout(rest, 160);
  }, { passive: false });

  /* ---------- keyboard ---------- */
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    if (document.querySelector('dialog[open], .kbar.open, .kbar[open]')) return;
    if (e.target.closest?.('input, textarea, select, [contenteditable], [role=tablist]')) return;
    const k = e.key, big = e.shiftKey ? 3 : 1, H = screenH();
    if (mode === 'three' && m3?.isOpen) {   // arrows walk the highlight from room to room; Enter goes in
      const i = STEPS.indexOf(m3.hot || lastPlace), L = STEPS.length;
      if (k === 'ArrowRight' || k === 'ArrowDown') m3.hover(STEPS[(i + 1) % L]);
      else if (k === 'ArrowLeft' || k === 'ArrowUp') m3.hover(STEPS[(i - 1 + L) % L]);
      else if (k === 'Enter' && !e.target.closest?.('button, a')) go(m3.hot || lastPlace);
      else if (k === 'Escape' || k === '0' || k === '+' || k === '=') go(lastPlace);
      else return;
      e.preventDefault(); return;
    }
    const free = mode === 'free', pan = (dx, dy) => flyTo({ x: x + dx, y: y + dy, s }, settle, 320);
    if (k === 'ArrowDown') free ? pan(0, -140 * big) : nudge(H * 0.35 * big, 110);
    else if (k === 'ArrowUp') free ? pan(0, 140 * big) : nudge(-H * 0.35 * big, 110);
    else if (k === 'ArrowRight') free ? pan(-160 * big, 0) : step(1);
    else if (k === 'ArrowLeft') free ? pan(160 * big, 0) : step(-1);
    else if (k === 'PageDown' || k === ' ' && !e.target.closest('a,button')) free ? pan(0, -400) : nudge(H * 0.85, 120);
    else if (k === 'PageUp') free ? pan(0, 400) : nudge(-H * 0.85, 120);
    else if (k === '-' || k === '_' || k === '0') go('all');
    else if (k === '+' || k === '=') { if (free) backToPath(); }
    else if (k === 'Home') go('now');
    else if (k === 'End') go(STEPS[STEPS.length - 1]);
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

  function hideHint() { hint?.classList.add('gone'); }
  hideHint();   // nothing to teach: the room bar is right there

  /* ---------- the room bar: every room one click away, previous / next, the whole map ---------- */
  const tour = document.createElement('nav');
  tour.className = 'tour'; tour.setAttribute('aria-label', 'Rooms');
  const mk = (cls, html, label) => { const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.innerHTML = html; if (label) b.setAttribute('aria-label', label); return b; };
  const tPrev = mk('tour-prev', '<i aria-hidden="true">←</i>', 'Previous room');
  const tNext = mk('tour-next', '<i aria-hidden="true">→</i>', 'Next room');
  const tMap = mk('tour-map', ICON.map + '<span>Map</span>', 'See the whole map');
  const strip = document.createElement('div');
  strip.className = 'tour-rooms';
  const chips = Object.fromEntries(STEPS.map((pl) => {
    const b = mk('tour-room', ''); b.dataset.room = pl;
    const t = document.createElement('b'); t.textContent = LABEL[pl] || pl; b.append(t);
    b.addEventListener('click', () => go(pl));
    b.addEventListener('pointerenter', () => { if (mode === 'three' && !diving) m3?.hover(pl); });
    b.addEventListener('pointerleave', () => { if (mode === 'three' && !diving) m3?.hover(null); });
    const prev = STEPS[STEPS.indexOf(pl) - 1];
    if (prev && GROUP[prev] !== GROUP[pl]) b.classList.add('grp');   // a thin divider between groups
    strip.append(b);
    return [pl, b];
  }));
  const tProg = document.createElement('i');
  tProg.className = 'tour-prog'; tProg.setAttribute('aria-hidden', 'true');
  const tList = viewBtn('tour-list', ICON.list + '<span>List</span>', 'Switch to a plain list view', () => setView('list'));
  tour.append(strip, tMap, tList);   // no previous / next or progress: the rooms aren't a sequence
  document.body.append(tour);
  const tBack = mk('to-map', '<i aria-hidden="true">←</i>Back to map');   // the way out, at the top of every room
  tBack.addEventListener('click', () => go('all'));
  document.body.append(tBack);
  const glideBar = glider(strip);
  let lastPlace = 'now', lastProg = -1, lastChip = null;
  function progress() {
    const f = LEN ? wrap(p) / LEN : 0;
    if (Math.abs(f - lastProg) < 0.001) return;
    lastProg = f; tProg.style.transform = `scaleX(${f.toFixed(4)})`;
  }
  tMap.addEventListener('click', () => { if (mode === 'path') go('all'); else go(lastPlace); });
  function step(d) {
    const pl = inRoom() || lastPlace, i = STEPS.indexOf(pl), L = STEPS.length;
    if (mode !== 'path') { go(pl); return; }
    // inside a room that's taller than the screen, "previous" first goes back to its top
    if (d < 0 && wrap(p) > ROOMS[i].a + 2 && wrap(p) <= ROOMS[i].b + 2) { glideTo(ROOMS[i].a); return; }
    go(STEPS[(i + d + L) % L]);
  }
  tPrev.addEventListener('click', () => step(-1));
  tNext.addEventListener('click', () => step(1));
  const placesEl = document.getElementById('places');
  function togglePlaces() {}

  function chrome() {   // light up where you are in the room bar
    const going = anim || mode === 'three' ? heading : null;   // mid-flight: already show where you're headed
    const pl = going || inRoom() || (mode === 'path' ? lastPlace : null);
    if (pl) lastPlace = pl;
    const on = going || mode === 'path' ? chips[pl] : null;
    if (on !== lastChip) {
      lastChip?.removeAttribute('aria-current');
      on?.setAttribute('aria-current', 'location');
      lastChip = on; glideBar(on);
      if (on && strip.scrollWidth > strip.clientWidth) strip.scrollTo({ left: on.offsetLeft - (strip.clientWidth - on.offsetWidth) / 2, behavior: reduce ? 'auto' : 'smooth' });
    }
    tMap.querySelector('span').textContent = mode === 'path' ? 'Map' : 'Back';
    tBack.hidden = mode !== 'path';
    tMap.setAttribute('aria-label', mode === 'path' ? 'See the whole map' : 'Back to ' + NAME[lastPlace]);
  }

  /* ---------- the hallway, drawn on the floor between rooms; it fills in as you walk it ---------- */
  const esc = (t) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  function drawRoute() {
    if (!svg) return;
    svg.setAttribute('width', WW); svg.setAttribute('height', WH);
    svg.setAttribute('viewBox', `0 0 ${WW} ${WH}`);
    const narrow = phone(), cw = narrow ? 150 : 240;   // corridor width
    // Just a spoke from Home to each room: the rooms aren't in any order, so nothing says "next".
    let html = '';
    TH.forEach((th) => {
      const ex = C[0] + RAD * Math.cos(th), ey = C[1] + RAD * Math.sin(th);
      html += `<path class="hallw" d="M${C[0].toFixed(1)} ${C[1].toFixed(1)}L${ex.toFixed(1)} ${ey.toFixed(1)}" style="stroke-width:${cw}px"/>`;
    });
    svg.innerHTML = html;
    ringEl = svg; svg.style.transformOrigin = `${C[0]}px ${C[1]}px`;
    for (const l of labels) l.el.remove();
    labels = [];
    // on the whole map: a label for each group, just outside the orbit (turns with it)
    const groups = {};
    ORBIT.forEach((pl, k) => { (groups[GROUP[pl]] ||= []).push(TH[k]); });
    const out = RAD + Math.max(...ORBIT.map((pl) => Math.hypot(BASE[pl].w, BASE[pl].h))) / 2 + (narrow ? 160 : 260);
    for (const g in groups) {
      const th = groups[g].reduce((a, b) => a + b, 0) / groups[g].length;
      const at = [C[0] + out * Math.cos(th), C[1] + out * Math.sin(th)];
      const el = document.createElement('div');
      el.className = 'glabel'; el.setAttribute('aria-hidden', 'true');
      el.style.left = at[0] + 'px'; el.style.top = at[1] + 'px';
      el.innerHTML = `<span>${esc(g)}<i>${groups[g].length}</i></span>`;
      world.append(el); labels.push({ el, at });
    }
    orbit(phi);
    hallFill();
  }
  function hallFill() {
    const w = wrap(p);
    for (const h of HALLS) {
      const f = Math.max(0, Math.min(1, (w - h.a) / h.L));
      if (!h.el || Math.abs(f - h.f) < 0.002) continue;
      h.f = f; h.el.style.strokeDashoffset = (1 - f).toFixed(4);
    }
  }
  // the orbit keeps turning; on the hallway the camera rides along with it, so what you're reading holds still
  // The orbit turns only while you're looking at the whole map; on the hallway everything holds
  // still, so reading costs nothing frame to frame.
  let lastSpin = 0, spinning = 0, spinFrame = 0;
  function spin(now) {
    spinning = 0;
    if (mode !== 'free' || !OMEGA) { lastSpin = 0; return; }
    spinning = requestAnimationFrame(spin);
    if (document.hidden) return;
    const dt = lastSpin ? Math.min(100, now - lastSpin) : 16;
    lastSpin = now;
    orbit(phi + OMEGA * dt);
    if (!anim && ++spinFrame % 6 === 0) sense();   // which rooms are on screen changes slowly
  }
  function startSpin() { if (!spinning && OMEGA) spinning = requestAnimationFrame(spin); }


  /* ---------- start, and keep your place when the window changes ---------- */
  function anchorOf(q) {   // where you are, in terms that survive a re-layout
    q = wrap(q);
    let i = 0;
    while (i + 1 < ROOMS.length && ROOMS[i + 1].a <= q) i++;
    const r = ROOMS[i], n = ROOMS[i + 1];
    return q <= r.b ? { i, into: q - r.a } : { i, f: (q - r.b) / ((n ? n.a : LEN) - r.b || 1) };
  }
  function fromAnchor(k) {
    const r = ROOMS[k.i], n = ROOMS[k.i + 1];
    return k.into !== undefined ? Math.min(r.b, r.a + k.into) : r.b + k.f * ((n ? n.a : LEN) - r.b);
  }
  let relay = 0, lastSize = '';
  function relayout(force) {
    const size = innerWidth + 'x' + innerHeight;
    if (!force && size === lastSize) return;
    lastSize = size;
    const k = ROOMS.length && mode === 'path' ? anchorOf(tween ? tween.to : target) : null;
    measure();
    if (mode === 'three') { p = target = ROOMS[STEPS.indexOf(lastPlace)].a; const far = world.classList.contains('far'); place(); world.classList.toggle('far', far); return; }
    if (mode === 'path') { stopFly(); stopPath(); p = target = k ? fromAnchor(k) : 0; place(); }
    else if (s < ROOMY) { stopFly(); const o = overview(); x = o.x; y = o.y; s = o.s; apply(); }
    else backToPath();
    chrome();
  }
  addEventListener('resize', () => { cancelAnimationFrame(relay); relay = requestAnimationFrame(() => relayout()); });
  addEventListener('room:size', () => { cancelAnimationFrame(relay); relay = requestAnimationFrame(() => relayout(true)); });
  document.fonts?.ready.then(() => relayout(true));
  addEventListener('load', () => relayout(true));

  lastSize = innerWidth + 'x' + innerHeight;
  measure();
  const h = location.hash;
  const want = h.startsWith('#more-') ? byPlace[h.slice(6)] && '#' + byPlace[h.slice(6)].id : h && h.length > 1 && document.querySelector(h)?.closest('.station') ? h : '';
  if (want) {
    const el = document.querySelector(want), st = el.closest('.station');
    p = target = ROOMS[STEPS.indexOf(st.dataset.place)].a;
    place();
    if (el !== st) requestAnimationFrame(() => reveal(el, true));
  } else {
    p = target = 0;
    place();
  }
  sense(); chrome(); progress();
  if (root.classList.contains('m3-boot')) { if (location.hash.length < 2) boot3d(); else root.classList.remove('m3-boot', 'm3-open'); }
})();

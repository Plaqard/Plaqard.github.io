// The Rust room: three small Rust programs compiled to WebAssembly, played one at a time on one canvas.
// All three export the same functions: init(seed), tick(), frame_ptr(), width(), height(), pointer(x,y,down),
// action(id), stat(id). Each .wasm loads the first time it's picked; nothing runs off screen.
(() => {
  const TAP = matchMedia('(pointer:coarse)').matches ? 'Tap' : 'Click';
  const cv = document.getElementById('rs-cv');
  if (!cv) return;
  const room = cv.closest('.station'), world = document.getElementById('world'), ctx = cv.getContext('2d');
  const picks = [...room.querySelectorAll('.rs-pick')], over = room.querySelector('.rs-over'), say = document.getElementById('rs-say');
  const tools = room.querySelector('.rs-tools'), acts = room.querySelector('.rs-acts'), src = document.getElementById('rs-src'), cap = document.getElementById('rs-cap');
  const near = () => room.classList.contains('near') && !world?.classList.contains('far') && !document.hidden;
  let paused = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fig = room.querySelector('.rs'), full = document.createElement('button');
  const n0 = (v) => Math.round(v).toLocaleString('en-US');

  const DEMOS = {
    gridrace: {
      cap: 'Four planners, one map. Cyan is what each one searched; orange is the path it found.',
      hint: TAP + ' to move the goal', acts: [['New map', 0]], labels: ['Dijkstra', 'A*', 'Greedy', 'Theta*'],
      say: (s) => { over.querySelectorAll('b').forEach((b, i) => { const l = s(4 + i); b.textContent = n0(s(i)) + ' searched' + (l > 0 ? ' · path ' + l.toFixed(1) : ''); }); return TAP + ' to move the goal'; },
    },
    lostbot: {
      cap: 'Each cyan dot is one guess at where the robot is. Its laser scans rule out the wrong ones.',
      hint: TAP + ' to move the robot without telling it', acts: [['Kidnap', 0], ['Start lost', 1]],
      say: (s) => (s(2) > 0.5 ? `Found itself: ${s(0).toFixed(2)} m off` : 'Lost. Looking around…') + ` · ${n0(s(1))} guesses`,
    },
    sandtable: {
      cap: 'Every pixel is a grain with its own rules. Pick a material and draw.',
      hint: 'Drag to draw', acts: [['Reset', 0], ['Clear', 1]],
      tools: [['Sand', 10], ['Water', 11], ['Oil', 12], ['Fire', 13], ['Lava', 14], ['Plant', 15], ['Wood', 18], ['Stone', 16], ['Erase', 17]],
      say: (s) => `${n0(s(0))} grains · ${n0(s(1))} of ${n0(s(2))} tiles awake`,
    },
  };

  let key = 'gridrace', failed = false, cur = null, raf = 0, last = 0, owed = 0, told = 0, img = null;
  const loaded = {};
  const load = (k) => (loaded[k] ||= fetch(`assets/wasm/${k}.wasm?v=1`)
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
    .then((b) => WebAssembly.instantiate(b, {}))
    .then(({ instance }) => { const x = instance.exports; x.init((Math.random() * 2 ** 32) >>> 0); return x; })
    .catch((e) => { delete loaded[k]; throw e; }));

  function draw() {
    const w = cur.width(), h = cur.height(), p = cur.frame_ptr(), buf = cur.memory.buffer;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    if (!img || img.data.buffer !== buf || img.data.byteOffset !== p) img = new ImageData(new Uint8ClampedArray(buf, p, w * h * 4), w, h);   // its memory can move when it grows
    ctx.putImageData(img, 0, 0);
  }
  function tell() { const t = DEMOS[key].say((i) => cur.stat(i)); if (say.textContent !== t) say.textContent = t; }
  function frame(t) {
    raf = 0;
    if (!cur || paused || !near()) return;
    owed = Math.min(owed + (last ? t - last : 17), 50); last = t;
    let n = 0; while (owed >= 16 && n < 3) { cur.tick(); owed -= 16.67; n++; }
    if (n) draw();
    if (t - told > 200) { told = t; tell(); }
    raf = requestAnimationFrame(frame);
  }
  async function wake() {
    if (raf || !near()) return;
    if (!cur) {
      const k = key;
      try { const x = await load(k); if (k !== key || cur) return; cur = x; img = null; cur.tick(); draw(); tell(); if (paused) say.textContent = DEMOS[key].hint; }
      catch { if (k === key) { failed = true; say.textContent = 'This demo couldn’t load. Pick it again to retry.'; } return; }
    }
    if (!paused && !raf && near()) { last = 0; owed = 0; raf = requestAnimationFrame(frame); }
  }
  const once = () => { if (cur && paused) { cur.tick(); draw(); tell(); } };   // paused: still answer a click

  const btn = (text, fn, cls = '') => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.className = cls; b.addEventListener('click', fn); return b; };
  function pick(k) {
    key = k; failed = false; cur = null; img = null; ctx.clearRect(0, 0, cv.width, cv.height); cancelAnimationFrame(raf); raf = 0;
    const d = DEMOS[k];
    picks.forEach((b) => b.setAttribute('aria-pressed', b.dataset.demo === k));
    src.href = 'https://github.com/Plaqard/' + k; src.setAttribute('aria-label', `${k} source on GitHub`);
    cap.textContent = d.cap; say.textContent = 'Loading…';
    cv.style.touchAction = d.tools ? 'none' : 'manipulation';
    cv.setAttribute('aria-label', `${k}, running live. ${d.cap}`);
    over.replaceChildren(...(d.labels || []).map((n) => { const s = document.createElement('span'); s.append(n, document.createElement('b')); return s; }));
    acts.replaceChildren(
      ...d.acts.map(([n, id]) => btn(n, () => { cur?.action(id); once(); })),
      btn(paused ? 'Play' : 'Pause', (e) => { paused = !paused; e.target.textContent = paused ? 'Play' : 'Pause'; wake(); }));
    tools.hidden = !d.tools;
    tools.replaceChildren(...(d.tools || []).map(([n, id], i) => {
      const b = btn(n, () => { cur?.action(id); tools.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x === b)); });
      b.setAttribute('aria-pressed', i === 0); return b;
    }));
    size(); dispatchEvent(new Event('room:size'));   // the controls differ, so the room may need refitting
    if (d.tools) load(k).then((x) => { const on = [...tools.children].findIndex((b) => b.getAttribute('aria-pressed') === 'true'); if (key === k) x.action(d.tools[Math.max(0, on)][1]); }).catch(() => {});
    wake();
  }

  /* full screen: the whole player, controls included, so the picture gets the height they leave */
  function size() { if (document.fullscreenElement === fig) fig.style.setProperty('--ctl', tools.offsetHeight + fig.querySelector('.map-bar').offsetHeight + 'px'); }
  addEventListener('resize', size);
  if (fig.requestFullscreen) {
    full.type = 'button'; full.className = 'rs-full'; full.textContent = 'Full screen'; src.before(full);
    full.addEventListener('click', () => (document.fullscreenElement ? document.exitFullscreen() : fig.requestFullscreen()).catch(() => {}));
    document.addEventListener('fullscreenchange', () => { full.textContent = document.fullscreenElement ? 'Exit' : 'Full screen'; size(); wake(); });
    fig.addEventListener('keydown', (e) => { if (document.fullscreenElement) e.stopPropagation(); });   // the map's keys would move it behind the player
  }

  /* the pointer, in the demo's own pixels. The map never sees it, so drawing doesn't drag the room */
  let down = false, touch = false;
  const send = (e, on) => {
    if (!cur) return;
    const r = cv.getBoundingClientRect();
    cur.pointer(Math.floor(((e.clientX - r.left) / r.width) * cv.width), Math.floor(((e.clientY - r.top) / r.height) * cv.height), on ? 1 : 0);
    once();
  };
  cv.addEventListener('pointerdown', (e) => { touch = e.pointerType !== 'mouse'; if (e.button || (!DEMOS[key].tools && e.pointerType !== 'mouse')) return; e.stopPropagation(); down = true; cv.setPointerCapture(e.pointerId); send(e, true); });
  cv.addEventListener('pointermove', (e) => { if (!down) return; e.stopPropagation(); send(e, true); });
  for (const n of ['pointerup', 'pointercancel']) cv.addEventListener(n, (e) => { if (!down) return; e.stopPropagation(); down = false; send(e, false); });
  cv.addEventListener('click', (e) => { if (!DEMOS[key].tools && touch) { send(e, true); send(e, false); } });   // touch: a tap, so a finger can still scroll past

  picks.forEach((b) => b.addEventListener('click', () => { if (b.dataset.demo !== key || failed) pick(b.dataset.demo); }));
  addEventListener('map:near', wake);
  document.addEventListener('visibilitychange', wake);
  const seen = new MutationObserver(wake);
  for (const el of [room, world]) if (el) seen.observe(el, { attributes: true, attributeFilter: ['class'] });
  pick(key);
})();

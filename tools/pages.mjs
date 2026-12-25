// Builds the project pages (work/<name>/index.html) and sitemap.xml from details.js, so a project's
// words live in one place. With --cards it also redraws the link-preview pictures and the app icon
// from the site's own 3D map, using headless Chrome and the local server on port 8765.
//   node tools/pages.mjs            after editing details.js
//   node tools/pages.mjs --cards    after changing the map's look
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), SITE = 'https://plaqard.github.io';
const src = readFileSync(join(ROOT, 'details.js'), 'utf8'), a = src.indexOf('const P = {') + 10, b = src.indexOf('\n  };', a);
const P = new Function('return ' + src.slice(a, b) + '\n}')();
const PAGES = {   // key: folder, room colour, card heading, camera [yaw, tilt, distance]
  xlerobot: ['xlerobot', '#7d6213', 'Teaching a robot to find its way', [0.5, 0.42, 8.6]],
  rover: ['rover', '#7d6213', 'Eyes for a rover', [0.35, 0.3, 8.4]],
  nist: ['nist', '#1b4480', 'Agents that read the schema', [-0.4, 0.28, 8.8]],
  huibin: ['food', '#1b4480', 'How fresh is this food?', [0.55, 0.3, 8.6]],
  nycu: ['vr', '#1b4480', 'Is Gaussian Splatting VR’s silver bullet?', [0.3, 0.26, 8.8]],
  theater: ['planetarium', '#0a6b35', 'Python for the planetarium', [0.45, 0.3, 8.8]],
};
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const abs = (h) => (h.startsWith('#') ? '/' + h : h);
const FONTS = 'https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;700&family=IBM+Plex+Sans:wght@400;500;600&family=JetBrains+Mono:wght@500&display=swap';

for (const [k, [dir, color, head]] of Object.entries(PAGES)) {
  const p = P[k], url = `${SITE}/work/${dir}/`, li = (x) => `<li>${esc(x)}</li>`;
  mkdirSync(join(ROOT, 'work', dir), { recursive: true });
  writeFileSync(join(ROOT, 'work', dir, 'index.html'), `<!doctype html>
<!-- made by tools/pages.mjs from details.js; edit the words there -->
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(head)} · Charlie Hsu</title>
<meta name="description" content="${esc(p.lede)}">
<meta name="theme-color" content="#0c2340">
<link rel="canonical" href="${url}">
<link rel="icon" href="/favicon.svg?v=6" type="image/svg+xml">
<link rel="apple-touch-icon" href="/assets/apple-touch-icon.png?v=5">
<meta property="og:type" content="article">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${esc(head)}">
<meta property="og:description" content="${esc(p.lede)}">
<meta property="og:image" content="${SITE}/assets/card-${dir}.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="${FONTS}" rel="stylesheet">
<link rel="stylesheet" href="/work/work.css?v=8">
</head>
<body style="--c:${color}">
<header><a class="me" href="/?view=map"><i></i>Charlie Hsu</a><nav><a href="/assets/Charlie_Hsu_Resume.pdf">Resume</a><a href="mailto:chsu2@nd.edu">Email</a></nav></header>
<main>
  <a class="back" href="/?view=map">← Back to map</a>
  <p class="meta">${esc(p.when)} · ${esc(p.org)}${p.role && p.role !== 'Developer' ? ' · ' + esc(p.role) : ''}</p>
  <h1>${esc(head)}</h1>
  <p class="lede">${esc(p.lede)}</p>
  <img src="/assets/card-${dir}-art.jpg" width="1200" height="500" alt="">
  <p class="go"><a class="btn" href="/#${p.at}">See it on the map</a></p>
${p.nums.length ? `  <dl class="nums">${p.nums.map((n) => `<div><dt>${esc(n.b)}</dt><dd><b>${esc(n.s)}</b>${esc(n.m)}</dd></div>`).join('')}</dl>\n` : ''}  <h2>${esc(p.flowTitle)}</h2>
  <ol class="steps">${p.steps.map((s) => `<li><h3>${esc(s.t)}</h3><p>${esc(s.d)}</p></li>`).join('')}</ol>
  <h2>What I did</h2>
  <ul>${p.did.map(li).join('')}</ul>
  <h2>Tools</h2>
  <p class="tools">${p.tools.map((t) => `<span>${esc(t)}</span>`).join('')}</p>
${p.links.length ? `  <ul class="links">${p.links.map((l) => `<li><a href="${esc(abs(l.href))}">${esc(l.t)}</a></li>`).join('')}</ul>\n` : ''}</main>
<footer><h2>More work</h2><ul>${Object.entries(PAGES).filter(([j]) => j !== k).map(([, [d, c, h]]) => `<li style="--c:${c}"><a href="/work/${d}/">${esc(h)}</a></li>`).join('')}</ul></footer>
</body>
</html>
`);
}
writeFileSync(join(ROOT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['', ...Object.values(PAGES).map(([d]) => `work/${d}/`)].map((u) => `  <url><loc>${SITE}/${u}</loc></url>`).join('\n')}\n</urlset>\n`);
writeFileSync(join(ROOT, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`);
console.log('pages:', Object.keys(PAGES).length);

if (process.argv.includes('--cards')) {
  const dir = mkdtempSync(join(tmpdir(), 'cards-'));
  const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--remote-debugging-port=9333', `--user-data-dir=${dir}`, '--no-first-run', '--hide-scrollbars', '--window-size=1200,630', 'about:blank'], { stdio: 'ignore' });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    let tab; for (let i = 0; i < 40 && !tab; i++) { await wait(250); try { tab = (await (await fetch('http://127.0.0.1:9333/json')).json()).find((t) => t.type === 'page'); } catch {} }
    const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
    let id = 0; const open = new Map(); ws.onmessage = (e) => { const m = JSON.parse(e.data); if (open.has(m.id)) { open.get(m.id)(m); open.delete(m.id); } };
    const cdp = (method, params = {}) => new Promise((r) => { open.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
    const run = async (expression) => { const r = (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result; if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'page error'); return r.result.value; };
    const size = (w, h) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    const shot = async (file, type, w, h) => { await size(w, h); await wait(250); const r = await cdp('Page.captureScreenshot', { format: type, ...(type === 'jpeg' ? { quality: 86 } : {}), clip: { x: 0, y: 0, width: w, height: h, scale: 1 } }); writeFileSync(join(ROOT, 'assets', file), Buffer.from(r.result.data, 'base64')); console.log(file); };
    await cdp('Page.enable'); await size(1200, 630);
    await cdp('Page.addScriptToEvaluateOnNewDocument', { source: "addEventListener('map:3d', (e) => { window.__m = e.detail; });" });
    await cdp('Page.navigate', { url: 'http://localhost:8765/?view=map' });
    for (let i = 0; i < 60 && !(await run('!!(window.__m && window.__m.dbg.bot())')); i++) await wait(250);
    await wait(2500);
    // one overlay the cards are laid out in, over the page
    await run(`(() => { const o = document.createElement('div'); o.id = 'card'; document.body.append(o);
      const s = document.createElement('style'); s.textContent = \`#card{position:fixed;inset:0;z-index:9999;background:linear-gradient(180deg,#dbe6f6 0,#e9f0fa 22%,#fffefa 46%,#fdf3d6 74%,#f6e3b0 100%);overflow:hidden;color:#0c2340}
      #card canvas{position:absolute;left:0;top:0;filter:invert(1) hue-rotate(180deg)}#card .shade{position:absolute;inset:0;background:linear-gradient(90deg,rgba(255,255,255,.75) 18%,rgba(255,255,255,.5) 42%,transparent 66%)}
      #card h1{position:absolute;left:64px;top:150px;margin:0;width:600px;font:700 82px/1 "Space Grotesk";letter-spacing:-.035em;text-wrap:balance}#card h1.big{font-size:118px;top:176px}
      #card p{position:absolute;left:66px;margin:0;font:500 25px/1.45 "JetBrains Mono";color:#1f3552;width:560px}
      #card .top{top:64px;color:var(--c);font-size:23px}#card .low{top:535px}#card .low.two{top:500px}
      #card .edge{position:absolute;left:0;top:0;bottom:0;width:12px;background:var(--c)}\`; document.head.append(s);
      window.__art = (w, h, k, v, side) => __m.still(w, h, (P) => ({ x: P[k].at.x - side * Math.cos(v[0]), y: 1.15, z: P[k].at.z + side * Math.sin(v[0]), yaw: v[0], el: v[1], d: v[2], calm: 1 })); })()`);
    const lay = (c, html, art) => run(`(() => { const o = document.getElementById('card'); o.style.setProperty('--c', ${JSON.stringify(c)}); o.innerHTML = ${JSON.stringify(html)}; o.prepend(${art}); return document.fonts.ready.then(() => 1); })()`);
    for (const [k, [d, c, head, v]] of Object.entries(PAGES)) {
      await size(1200, 630);
      await lay(c, `<div class="shade"></div><div class="edge"></div><p class="top">${esc(P[k].org.split(' · ')[0])}</p><h1>${esc(head)}</h1><p class="low">Charlie Hsu</p>`, `__art(1200, 630, '${k}', ${JSON.stringify(v)}, 2.5)`); await shot(`card-${d}.jpg`, 'jpeg', 1200, 630);
      await lay(c, '', `__art(1200, 500, '${k}', ${JSON.stringify([v[0], v[1], v[2] * 0.95])}, 0)`); await shot(`card-${d}-art.jpg`, 'jpeg', 1200, 500);
    }
    await size(1200, 630);
    await lay('#7d6213', '<div class="shade"></div><div class="edge"></div><p class="top">Robotics + machine learning</p><h1 class="big">Charlie Hsu</h1><p class="low two">Computer science, Notre Dame<br>Incoming at Deloitte, summer 2027</p>', "__m.still(1200, 630, { x: -4.6, y: 1.6, z: 0, yaw: 0.32, el: 0.42, d: 19, calm: 1 })"); await shot('og.jpg', 'jpeg', 1200, 630);
    const icon = readFileSync(join(ROOT, 'favicon.svg'), 'utf8').replace('<svg ', '<svg width="180" height="180" style="position:absolute;left:0;top:0" ').replace(/rx="\d+"( fill="#0c2340")/, 'rx="0"$1');
    await lay('#7d6213', icon, "document.createElement('span')"); await shot('apple-touch-icon.png', 'png', 180, 180);
    ws.close();
  } finally { chrome.kill(); await wait(500); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
}

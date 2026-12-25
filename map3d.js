// The whole map, in 3D: Home in the middle, a lit platform for every room carrying a model of its
// project, and a point-cloud landscape round it that a LiDAR sweep passes over.
// map.js opens it (open), dives into a room (enter) and owns everything else.
// It renders only while it is showing: about 30 frames a second at rest, and it lowers its own
// resolution if the device can't keep up. The robot is the hero's model; the walls on the XLeRobot
// platform are the real RTAB-Map scan (assets/rtabmap.png).
import * as THREE from 'three';

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

const { sin, cos, PI, min, max, hypot, abs, exp } = Math;
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, x) => { x = min(1, max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
const ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
let seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

const ORANGE = 0xff6a3d, CYAN = 0x5fd4e0, AMBER = 0xffc46b, VIOLET = 0xa99bff, CREAM = 0xece8e1;
const TINT = { Home: ORANGE, Robots: ORANGE, 'AI & vision': CYAN, Papers: AMBER, Also: VIOLET };
const INK = { [ORANGE]: '#a5330a', [CYAN]: '#09606f', [AMBER]: '#744b00', [VIOLET]: '#4f3cbd', [CREAM]: '#241a0f' };   // the same colours for the labels, which sit on beige (style.css turns the canvas over)
const RAD = 1.9, HUB = 2.7, BOT = 3.2;   // platform radii

/* ---------- materials ---------- */
const OUT = '\n#include <colorspace_fragment>\n';
const uTime = { value: 0 }, uPx = { value: 1 };
// dark glass with a lit rim: opaque, so there is nothing to sort and little to overdraw
function glass(color, k = 1) {
  return new THREE.ShaderMaterial({
    uniforms: { c: { value: new THREE.Color(color) }, k: { value: k } },
    vertexShader: `varying vec3 n; varying vec3 v; varying vec3 w;
      void main(){ vec4 p = vec4(position,1.); vec3 m = normal;
      #ifdef USE_INSTANCING
        p = instanceMatrix*p; m = mat3(instanceMatrix)*m;
      #endif
      vec4 q = modelViewMatrix*p; n = normalize(normalMatrix*m); w = normalize(mat3(modelMatrix)*m); v = normalize(-q.xyz); gl_Position = projectionMatrix*q; }`,
    fragmentShader: `uniform vec3 c; uniform float k; varying vec3 n; varying vec3 v; varying vec3 w;
      void main(){ vec3 N = normalize(w); float f = pow(1.-abs(dot(normalize(n),normalize(v))),3.), l = max(0.,dot(N,normalize(vec3(-.5,.75,.45))));
      gl_FragColor = vec4(vec3(.006,.009,.012) + (c*(.018+.3*l*l*l) + mix(c,vec3(1.),.35)*(.12*pow(l,12.)+.5*f))*k, 1.); ${OUT} }`,
  });
}
const line = (color, opacity = 0.9) => new THREE.LineBasicMaterial({ color, transparent: true, opacity });
const glow = (frag, uniforms, extra) => new THREE.ShaderMaterial({
  uniforms: { t: uTime, ...uniforms }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `uniform float t; uniform vec3 c; uniform float on; varying vec2 u; void main(){ ${frag} ${OUT} }`, ...extra,
});
function solid(geo, mat, edge, parent, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  if (edge) m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), edge));
  m.position.set(x, y, z); parent.add(m);
  return m;
}
const box = (a, b, c) => new THREE.BoxGeometry(a, b, c);
function wire(points, mat, parent) { const l = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(points), mat); parent.add(l); return l; }
const dotMat = (color, size, soft) => new THREE.ShaderMaterial({
  uniforms: { c: { value: new THREE.Color(color) }, px: uPx, size: { value: size } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: 'uniform float px; uniform float size; void main(){ vec4 q = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*q; gl_PointSize = max(1.5, size*px/-q.z); }',
  fragmentShader: `uniform vec3 c; void main(){ float r = length(gl_PointCoord-.5)*2.; float a = ${soft ? 'exp(-4.5*r*r)*.75' : 'smoothstep(1.,.5,r)'}; if (a < .02) discard; gl_FragColor = vec4(c, a); ${OUT} }`,
});
const cloud = (pts, mat, parent) => { const p = new THREE.Points(new THREE.BufferGeometry().setFromPoints(pts), mat); parent.add(p); return p; };

let robotIn = null, bot = null;   // bot: the robot's holder, once it has loaded
function robotOn(g, { makeRobot, makeCone, qOf }) {
  const R = makeRobot(), skin = glass(CREAM, 1.25), ink = line(CREAM, 0.7);
  R.robot.traverse((o) => { if (o.isMesh && !o.geometry.attributes.normal) o.geometry.computeVertexNormals(); });   // the hero only draws outlines, so the file has none
  makeCone(R.headCam, 0.36);
  R.robot.traverse((o) => { let p = o, cone = false; while (p && p !== R.robot) { if (p === R.headCam) cone = true; p = p.parent; } if (cone && o.material?.color?.getHex?.() === ORANGE) return; if (o.isLineSegments) o.material = ink; else if (o.isMesh) o.material = skin; });
  R.setBase(0, 0, 0);
  const a = qOf('rest'), b = qOf('move.ab.over_src');
  const pose = (u) => R.setPose(a.map((v, i) => lerp(v, b[i], u)), u);
  const holder = new THREE.Group(); holder.add(R.robot); holder.scale.setScalar(BOT); g.add(holder);
  pose(0.6); R.robot.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(R.chassis || R.robot), c = bb.getCenter(V(0, 0, 0));
  R.robot.position.x -= c.x / BOT; R.robot.position.z -= c.z / BOT;
  holder.rotation.y = 1.15; bot = { holder, R, home: g, stow: 0, pan: 0 };
  const cone = R.headCam.children[R.headCam.children.length - 1]; let born = 0;
  return (t) => {
    if (born !== null) { born ||= t; const u = reduce ? 1 : min(1, (t - born) / 1.2); skin.uniforms.k.value = 1.25 * u; ink.opacity = 0.7 * u; cone.visible = u === 1; if (u === 1) born = null; }
    pose((0.5 - 0.5 * cos(t * 0.35)) * (1 - bot.stow)); bot.pan = lerp(0.8 * sin(t * 0.5), 0.3 * sin(t * 1.1), bot.stow); R.setJoint('head_pan_joint', bot.pan); R.setJoint('head_tilt_joint', 0.3); };
}

/* ---------- one model per room: build(g, color) returns what moves, tick(t) ---------- */
const MODELS = {
  now(g) {   // the robot itself, looking round with its depth camera. Its file is the biggest on the site, so the map opens without it and it fades in
    let tick = null;
    import('./sim.js?v=4').then((sim) => { tick = robotOn(g, sim); robotIn?.(); }).catch(() => {});
    return (t) => tick?.(t);
  },
  xlerobot(g, c) {   // the first real room map, its walls stood up
    const img = new Image(), mat = glass(0xffb08c, 2.2);
    img.onload = () => {
      const W = img.width, H = img.height, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      const x = cv.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
      const d = x.getImageData(0, 0, W, H).data, S = 3, walls = [], floor = [];
      let x0 = 1e9, x1 = 0, y0 = 1e9, y1 = 0;
      for (let r = 0; r < H - S; r += S) for (let q = 0; q < W - S; q += S) {
        let w = 0, f = 0;
        for (let i = 0; i < S; i++) for (let j = 0; j < S; j++) { const v = d[((r + i) * W + q + j) * 4]; if (v < 60) w++; else if (v > 240) f++; }
        if (w >= 3) walls.push([q, r]); else if (f > 5) floor.push([q, r]);
        if (w >= 3 || f > 5) { x0 = min(x0, q); x1 = max(x1, q); y0 = min(y0, r); y1 = max(y1, r); }
      }
      const k = 3.45 / (x1 - x0), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, m = new THREE.Matrix4();
      const w = new THREE.InstancedMesh(box(S * k, 1, S * k), mat, walls.length);
      walls.forEach(([q, r], i) => { const h = 0.26 + 0.07 * rnd(); m.makeScale(1, h, 1).setPosition((q - cx) * k, h / 2, (r - cy) * k); w.setMatrixAt(i, m); });
      g.add(w);
      cloud(floor.map(([q, r]) => V((q - cx) * k, 0.02, (r - cy) * k)), dotMat(ORANGE, 0.03), g);
      api?.poke();
    };
    img.src = 'assets/rtabmap.png';
    const pin = solid(new THREE.ConeGeometry(0.11, 0.3, 4), glass(CREAM, 2), line(CREAM), g, -0.55, 1, 0); pin.rotation.x = PI;
    g.rotation.y = -0.25;
    return (t) => { pin.position.y = 1 + 0.08 * sin(t * 1.6); pin.rotation.y = t * 0.8; };
  },
  rover(g, c) {   // a six-wheeler that has found its hammer
    const m = glass(c), e = line(c), e2 = line(CREAM, 0.7), r = new THREE.Group(), wheels = []; g.add(r);
    solid(box(1.35, 0.3, 0.8), m, e, r, 0, 0.72, 0);
    solid(box(0.9, 0.06, 1), m, e2, r, -0.2, 0.95, 0);
    solid(box(0.08, 0.85, 0.08), m, e, r, 0.5, 1.25, 0);
    const head = solid(box(0.2, 0.2, 0.5), m, e, r, 0.52, 1.75, 0);
    for (const x of [-0.62, 0, 0.62]) for (const z of [-0.6, 0.6]) {
      const w = new THREE.CylinderGeometry(0.27, 0.27, 0.2, 12); w.rotateX(PI / 2);
      wheels.push(solid(w, m, e2, r, x, 0.28, z));
    }
    r.position.x = -0.45;
    const h = new THREE.Group(); h.position.set(1.15, 0.12, 0.45); h.rotation.y = 0.6; g.add(h);
    solid(box(0.62, 0.07, 0.07), glass(CREAM, 1.4), line(CREAM), h);
    solid(box(0.16, 0.18, 0.4), glass(CREAM, 1.6), line(CREAM), h, 0.33, 0.03, 0);
    const pts = [];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) { const x = sx * 0.48, y = 0.2 + sy * 0.34; pts.push(V(x, y, 0), V(x - sx * 0.16, y, 0), V(x, y, 0), V(x, y - sy * 0.16, 0)); }
    const f = wire(pts, line(ORANGE, 1), g); f.position.copy(h.position); f.rotation.y = -0.1;
    const beam = new THREE.BufferGeometry().setFromPoints([V(0.17, 1.72, 0), V(0.75, 0.06, 0.2), V(1.55, 0.06, 0.75)]);
    g.add(new THREE.Mesh(beam, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false })));
    g.rotation.y = -0.45;
    return (t) => { const x = 0.1 * sin(t * 0.7); r.position.x = -0.45 + x; wheels.forEach((w) => { w.rotation.z = -x / 0.27; }); f.scale.setScalar(1 + 0.05 * sin(t * 2.4)); };
  },
  nist(g, c) {   // an agent, one database layer, many databases; requests go down and come back
    const m = glass(c), e = line(c), dim = line(c, 0.45);
    const agent = solid(new THREE.IcosahedronGeometry(0.36, 0), glass(ORANGE, 1.6), line(ORANGE), g, 0, 2.15, 0);
    solid(box(2.2, 0.14, 0.8), m, e, g, 0, 1.2, 0);
    const cyl = new THREE.CylinderGeometry(0.33, 0.33, 0.55, 20), ringG = new THREE.TorusGeometry(0.33, 0.012, 4, 28); ringG.rotateX(PI / 2);
    const legs = [];
    for (const x of [-0.85, 0, 0.85]) {
      solid(cyl, m, e, g, x, 0.3, 0);
      for (const y of [0.2, 0.4]) { const r = new THREE.Mesh(ringG, new THREE.MeshBasicMaterial({ color: c })); r.position.set(x, y, 0); g.add(r); }
      legs.push(V(0, 1.85, 0), V(x, 1.28, 0), V(x, 1.12, 0), V(x, 0.58, 0));
    }
    wire(legs, dim, g);
    const pulse = [0, 1, 2].map(() => solid(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: CREAM }), null, g));
    g.rotation.y = 0.3;
    return (t) => {
      agent.rotation.y = t * 0.6;
      pulse.forEach((p, i) => { const x = (i - 1) * 0.85, u = (t * 0.35 + i * 0.37) % 2, k = u < 1 ? u : 2 - u; if (k < 0.5) p.position.set(x * k * 2, lerp(1.85, 1.28, k * 2), 0); else p.position.set(x, lerp(1.28, 0.58, k * 2 - 1), 0); });
    };
  },
  huibin(g, c) {   // ResNet-18: a sample goes in, eight blocks, two answers come out
    const e = line(c), g2 = new THREE.Group(); g.add(g2);
    const sample = new THREE.Mesh(box(0.05, 1.1, 1.1), new THREE.MeshBasicMaterial({ color: 0xcfd38f })); sample.position.set(-1.5, 0.85, 0); g2.add(sample);
    const slabs = []; let x = -1.15;
    for (let i = 0; i < 8; i++) {
      const s = i >> 1, h = [1.5, 1.15, 0.85, 0.6][s], w = [0.08, 0.13, 0.19, 0.27][s];
      x += w / 2; slabs.push(solid(box(w, h, h), glass(s === 3 ? ORANGE : c, 1.1), s === 3 ? line(ORANGE) : e, g2, x, 0.85, 0)); x += w / 2 + 0.09;
    }
    wire([V(-1.5, 0.85, 0), V(x, 0.85, 0), V(x, 0.85, 0), V(x + 0.25, 1.15, 0), V(x, 0.85, 0), V(x + 0.25, 0.55, 0)], line(CREAM, 0.6), g2);
    for (const y of [1.15, 0.55]) solid(new THREE.SphereGeometry(0.1, 12, 8), new THREE.MeshBasicMaterial({ color: y > 1 ? ORANGE : CREAM }), null, g2, x + 0.28, y, 0);
    g2.position.x = -0.05; g.rotation.y = 0.5;
    return (t) => { const u = (t * 0.45) % 1.6; slabs.forEach((s, i) => { s.material.uniforms.k.value = 1 + 2.4 * exp(-40 * (u - i / 8) ** 2); }); };
  },
  nycu(g, c) {   // the study's two contenders: a cube of Gaussians (smooth) and a mesh (9 FPS)
    const P = [], D = [];
    for (const a of [-1, 1]) for (const b of [-1, 1]) for (let i = 0; i <= 14; i++) { const u = i / 7 - 1, j = () => (rnd() - 0.5) * 0.12; for (const q of [[u, a, b], [a, u, b], [a, b, u]]) P.push(V(q[0] + j(), q[1] + j(), q[2] + j())); }
    for (let i = 0; i < 120; i++) { const f = i % 3, s = i % 2 ? 1 : -1, q = [rnd() * 2 - 1, rnd() * 2 - 1]; q.splice(f, 0, s); D.push(V(...q)); }
    const a = new THREE.Group(); a.position.set(-0.68, 1.3, 0); a.scale.setScalar(0.52); g.add(a);
    cloud(P, dotMat(ORANGE, 0.2, true), a); cloud(D, dotMat(ORANGE, 0.13, true), a);
    const b = solid(box(1, 1, 1), glass(c, 0.9), line(CREAM), g, 0.85, 1.2, 0); b.scale.setScalar(0.85);
    wire([V(-0.68, 0.02, 0), V(-0.68, 0.45, 0), V(0.85, 0.02, 0), V(0.85, 0.45, 0)], line(c, 0.5), g);
    return (t) => { a.rotation.set(0.35, t * 0.5, 0); const s = Math.floor(t * 9) / 9; b.rotation.set(0.35, s * 0.5, 0); };
  },
  papers(g, c) {   // three papers
    const pages = [];
    for (let i = 0; i < 3; i++) {
      const p = new THREE.Group(); g.add(p); pages.push(p);
      solid(box(1.15, 1.55, 0.04), glass(c, 0.8), line(c), p);
      const L = [], s = 0.026; let y = 0.58;
      for (const w of [0.85, 0.6]) { L.push(V(-0.44, y, s), V(-0.44 + w, y, s), V(-0.44, y - 0.015, s), V(-0.44 + w, y - 0.015, s)); y -= 0.1; }
      const T = []; y -= 0.06;
      for (let r = 0; r < 11; r++) { if (i !== 1 || r > 5) T.push(V(-0.44, y, s), V(-0.44 + (r % 5 === 4 ? 0.5 : 0.88), y, s)); y -= 0.085; }
      wire(L, line(CREAM, 1), p); wire(T, line(c, 0.55), p);
      if (i === 1) wire([V(-0.44, 0.3, s), V(0.44, 0.3, s), V(0.44, 0.3, s), V(0.44, -0.1, s), V(0.44, -0.1, s), V(-0.44, -0.1, s), V(-0.44, -0.1, s), V(-0.44, 0.3, s), V(-0.36, -0.03, s), V(-0.1, 0.1, s), V(-0.1, 0.1, s), V(0.1, 0.05, s), V(0.1, 0.05, s), V(0.36, 0.24, s)], line(ORANGE), p);
      p.position.set((i - 1) * 0.85, 1.25 + (i === 1 ? 0.18 : 0), i === 1 ? 0.3 : -0.12); p.rotation.y = -(i - 1) * 0.42; p.rotation.x = -0.12;
    }
    return (t) => pages.forEach((p, i) => { p.position.y = 1.25 + (i === 1 ? 0.18 : 0) + 0.05 * sin(t * 0.8 + i * 1.4); });
  },
  theater(g, c) {   // the dome, and what it shows
    const R = 1.55, L = [], a = (th, ph) => V(R * cos(ph) * cos(th), R * sin(ph), R * cos(ph) * sin(th));
    for (let i = 0; i < 16; i++) for (let j = 0; j < 8; j++) { const t0 = (i * PI) / 8, p0 = (j * PI) / 16; L.push(a(t0, p0), a(t0, p0 + PI / 16)); if (j % 2 === 0) L.push(a(t0, p0), a(t0 + PI / 16, p0), a(t0 + PI / 16, p0), a(t0 + PI / 8, p0)); }
    wire(L, line(c, 0.38), g);
    const S = []; for (let i = 0; i < 170; i++) { const p = a(rnd() * 2 * PI, Math.asin(rnd())); S.push(p.multiplyScalar(0.6 + 0.38 * rnd())); }
    const stars = cloud(S, dotMat(CREAM, 0.05), g);
    const s = new THREE.Group(); s.position.y = 0.78; s.rotation.set(0.35, 0, 0.3); g.add(s);
    solid(new THREE.SphereGeometry(0.36, 28, 18), glass(ORANGE, 1.7), null, s);
    for (const [r, w] of [[0.55, 0.05], [0.68, 0.09]]) { const q = new THREE.RingGeometry(r, r + w, 48); q.rotateX(PI / 2); s.add(new THREE.Mesh(q, new THREE.MeshBasicMaterial({ color: CREAM, side: THREE.DoubleSide, transparent: true, opacity: 0.8 }))); }
    return (t) => { stars.rotation.y = t * 0.05; s.rotation.y = t * 0.2; };
  },
  rust(g, c) {   // a cog, and three small blocks: the three programs
    const s = new THREE.Shape(), N = 12;
    for (let i = 0; i < N; i++) for (const [u, r] of [[0, 0.78], [0.22, 1], [0.5, 1], [0.72, 0.78]]) { const a = ((i + u) * 2 * PI) / N; s[i || u ? 'lineTo' : 'moveTo'](r * cos(a), r * sin(a)); }
    s.closePath(); const hole = new THREE.Path(); hole.absarc(0, 0, 0.4, 0, 2 * PI, true); s.holes.push(hole);
    const geo = new THREE.ExtrudeGeometry(s, { depth: 0.26, bevelEnabled: false, curveSegments: 20 }); geo.translate(0, 0, -0.13);
    const cog = solid(geo, glass(c, 1.1), line(c), g, 0, 1.12, 0);
    const bits = [ORANGE, CREAM, 0x5fd4e0].map((k) => solid(box(0.3, 0.3, 0.3), glass(k, 1.5), line(k), g));
    g.rotation.y = 0.35;
    return (t) => { cog.rotation.z = t * 0.25; bits.forEach((b, i) => { const a = -t * 0.3 + (i * 2 * PI) / 3; b.position.set(1.5 * cos(a), 0.4 + 0.08 * sin(t + i * 2), 1.2 * sin(a)); b.rotation.y = t * 0.5 + i; }); };
  },
  contact(g, c) {   // a dish, sending
    const p = []; for (let i = 0; i <= 10; i++) p.push(new THREE.Vector2(i * 0.095, (i * 0.095) ** 2 * 0.42));
    const m = glass(c, 1.1), e = line(c), d = new THREE.Group(), geo = new THREE.LatheGeometry(p, 28); m.side = THREE.DoubleSide;
    solid(new THREE.CylinderGeometry(0.1, 0.42, 0.85, 6), m, e, g, 0, 0.43, 0);
    d.position.y = 1.02; d.rotation.set(0.5, 0, -0.55); g.add(d);
    d.add(new THREE.Mesh(geo, m), new THREE.LineSegments(new THREE.WireframeGeometry(new THREE.LatheGeometry(p.filter((_, i) => i % 5 === 0), 14)), line(c, 0.35)));
    const f = V(0, 0.62, 0), at = (k) => V(0.93 * cos(k), 0.37, 0.93 * sin(k));
    wire([at(0), f, at(2.09), f, at(4.19), f], line(CREAM, 0.7), d);
    solid(new THREE.SphereGeometry(0.07, 10, 8), new THREE.MeshBasicMaterial({ color: ORANGE }), null, d, 0, 0.62, 0);
    const rings = [0, 1, 2].map(() => { const q = new THREE.TorusGeometry(0.5, 0.012, 5, 48); q.rotateX(PI / 2); const r = new THREE.Mesh(q, new THREE.MeshBasicMaterial({ color: ORANGE, transparent: true, depthWrite: false })); d.add(r); return r; });
    return (t) => { d.rotation.y = 0; g.rotation.y = 0.25 * sin(t * 0.25); rings.forEach((r, i) => { const u = (t * 0.22 + i / 3) % 1; r.position.y = 0.65 + u * 1.15; r.scale.setScalar(0.35 + u * 1.15); r.material.opacity = sin(PI * u) * 0.85; }); };
  },
};

let api = null;
export function create({ rooms, onPick, onHover }) {   // rooms: [{ place, name, when, group, title, stat }], Home first
  const root = document.createElement('div'); root.className = 'm3'; root.hidden = true;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });   // throws without WebGL: map.js then keeps the flat map
  root.append(renderer.domElement);
  const tags = document.createElement('div'); tags.className = 'm3-tags'; root.append(tags);
  const help = document.createElement('p'); help.className = 'm3-help'; help.setAttribute('aria-hidden', 'true');
  help.textContent = matchMedia('(pointer:coarse)').matches ? 'Tap a room to go in · drag to look around' : 'Click a room to go in · drag to look around · scroll to zoom'; root.append(help);
  document.body.append(root);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, 0.1, 160);

  /* ---------- the ground ---------- */
  const ground = new THREE.Points(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
    uniforms: { t: uTime, px: uPx, drive: { value: 0 }, calm: { value: 0 }, a: { value: new THREE.Color(0x3f8a99) }, b: { value: new THREE.Color(CREAM) }, o: { value: new THREE.Color(ORANGE) } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute float seen; uniform float drive; uniform float calm; uniform float t; uniform float px; uniform vec3 a; uniform vec3 b; uniform vec3 o; varying vec4 k;
      void main(){ vec4 q = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*q;
      float d = length(position.xz), r = mod(t*3.4, 46.), s = r-d, w = s > 0. ? exp(-s*.55) : exp(-s*s*9.);
      w *= smoothstep(2.6, 5., d)*(1.-smoothstep(34., 44., r))*(1.-drive)*(1.-calm);
      float sn = step(0., seen), fl = sn*exp(-max(0.,t-seen)*1.6)*drive;   // seen: when the robot's camera saw this point (-1: not yet)
      float h = clamp(position.y/5.,0.,1.);
      k = vec4(mix(mix(a,b,h*h), o, w*.9), (mix(.24,.5,smoothstep(9.,17.,d))+.55*h+.75*w)*(1.-smoothstep(26.,47.,d)));
      k.rgb = mix(k.rgb, mix(b, o, fl), drive*sn*(.35+.65*fl)); k.a *= mix(1., mix(.3, 1.5, sn), drive);
      gl_PointSize = max(1., (.055+.035*w+.03*h+.02*drive*sn+.05*fl)*px/-q.z); }`,
    fragmentShader: `varying vec4 k; void main(){ if (length(gl_PointCoord-.5) > .5) discard; gl_FragColor = k; ${OUT} }`,
  }));
  scene.add(ground);
  const noise = (x, z) => sin(x * 0.31 + 1.7) * cos(z * 0.27) + 0.6 * sin(x * 0.13 - z * 0.21 + 0.4) + 0.35 * sin(x * 0.83 + z * 0.61) + 0.2 * cos(x * 1.7 - z * 1.3);

  /* ---------- platforms ---------- */
  const hit = [], P = {};
  const disc = new THREE.CircleGeometry(1, 72), pad = new THREE.CylinderGeometry(1, 1.05, 1, 72), hoop = new THREE.TorusGeometry(1, 0.011, 6, 96), shaft = new THREE.CylinderGeometry(0.97, 0.97, 1, 48, 1, true);
  disc.rotateX(-PI / 2); hoop.rotateX(PI / 2);
  for (const r of rooms) {
    const R = r.place === 'now' ? HUB : RAD, color = TINT[r.group] || CREAM, c = { value: new THREE.Color(color) }, on = { value: 0 };
    const g = new THREE.Group(), lift = new THREE.Group(), model = new THREE.Group(); scene.add(g); g.add(lift);
    const halo = new THREE.Mesh(disc, glow('float r = length(u-.5)*2.; gl_FragColor = vec4(c, (.2+.35*on)*pow(max(0.,1.-r),1.6));', { c, on })); halo.scale.setScalar(R * 1.9); halo.position.y = 0.01; g.add(halo);
    const base = new THREE.Mesh(pad, glass(color, 0.22)); base.scale.set(R, 0.22, R); base.position.y = 0.13; lift.add(base);
    // the top: range rings, ticks and a slow radar hand
    const top = new THREE.Mesh(disc, glow(`vec2 q = u*2.-1.; float r = length(q), a = atan(q.y,q.x), w = fwidth(r)*1.2;
      float g = smoothstep(w,0.,abs(fract(r*4.)-.5)/4.)*.32*step(.1,r);
      g += step(.9,r)*step(r,.955)*step(.72,fract(a*11.459))*.55;
      float s = fract((a - t*.35)/6.28318); g += pow(1.-s,9.)*.16*step(r,.9);
      gl_FragColor = vec4(c, g*(.75+.9*on) + .05*pow(1.-r,2.) + .1*on);`, { c, on })); top.scale.setScalar(R); top.position.y = 0.245; lift.add(top);
    const rim = new THREE.Mesh(hoop, new THREE.MeshBasicMaterial({ color })); rim.scale.setScalar(R); rim.position.y = 0.24; lift.add(rim);
    const beam = new THREE.Mesh(shaft, glow('gl_FragColor = vec4(c, pow(1.-u.y,2.4)*(.11+.32*on));', { c, on })); beam.scale.set(R, 2.6, R); beam.position.y = 1.54; lift.add(beam);
    model.position.y = 0.25; lift.add(model);
    if (r.place !== 'now') model.scale.setScalar(1.06);
    const tick = MODELS[r.place]?.(model, color);
    const target = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 2.7, 16)); target.position.y = 1.35; target.visible = false; target.userData.place = r.place; g.add(target); hit.push(target);
    const tag = document.createElement('button'); tag.type = 'button'; tag.className = 'm3-tag'; tag.dataset.place = r.place; tag.style.setProperty('--c', INK[color]);
    tag.innerHTML = '<b></b><u></u><span><small></small><em></em><i></i></span>';
    tag.children[0].textContent = r.name; tag.children[1].textContent = r.short || ''; tag.querySelector('small').textContent = r.when; tag.querySelector('em').textContent = r.title; tag.querySelector('i').textContent = r.stat || '';
    tag.setAttribute('aria-label', `${r.name}, ${r.short}: ${r.title}`);
    tag.addEventListener('click', () => onPick(r.place));
    tag.addEventListener('pointerenter', () => hover(r.place)); tag.addEventListener('pointerleave', () => hover(null));
    tag.addEventListener('focus', () => hover(r.place)); tag.addEventListener('blur', () => hover(null));
    tags.append(tag);
    P[r.place] = { r, R, g, lift, on, tick, tag, want: 0, at: V(0, 0, 0), ph: rnd() * 6 };
  }
  // one warm pool of light under Home, so the eye starts there
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(17, 17).rotateX(-PI / 2), glow('float r = length(u-.5)*2.; gl_FragColor = vec4(c, .17*pow(max(0.,1.-r),2.2));', { c: { value: new THREE.Color(ORANGE) } }));
  pool.position.y = 0.005; scene.add(pool);
  // light runs out from Home along each path
  const paths = rooms.slice(1).map((r) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.5).rotateX(-PI / 2), glow(`float e = smoothstep(.06,.0,abs(abs(u.y-.5)-.42)), d = step(.45,fract(u.x*len*1.6))*step(abs(u.y-.5),.05);
      float p = fract(u.x-t*.16-ph), q = exp(-p*9.)*step(abs(u.y-.5),.13);
      gl_FragColor = vec4(c, (e*.3+d*.35+q*(.9+on))*(.6+on*.6));`, { c: { value: new THREE.Color(TINT[r.group] || CREAM) }, on: P[r.place].on, len: { value: 1 }, ph: { value: rnd() } }));
    m.material.fragmentShader = m.material.fragmentShader.replace('uniform float on;', 'uniform float on; uniform float len; uniform float ph;');
    m.position.y = 0.03; scene.add(m);
    return { m, place: r.place };
  });

  /* ---------- layout: a wide ellipse, or three across on a phone; then the camera backs off until it all fits ---------- */
  let bound = [10, 8];
  let W = 0, H = 0, inset = { t: 60, b: 100 }, quality = 1, tall = false, home = { x: 0, y: 0.5, z: 0, yaw: 0, el: 0.66, d: 30 }, shift = 0;
  function arrange() {
    const ring = rooms.slice(1);
    ring.forEach((r, i) => {
      // pairs either side of the front, so nothing stands in Home's way
      let x, z;
      if (tall) { const c = [[-1, 1], [-1, 1 / 3], [-1, -1 / 3], [-1, -1], [0, -1], [1, -1], [1, -1 / 3], [1, 1 / 3], [1, 1]][i % 9]; x = c[0] * 4.9; z = c[1] * min(10.8, max(9.6, 4.9 * H / W)); }
      else { const f = [[-4.3, 7.4], [-9.7, 4.1], [-10.6, -3.9], [-6.2, -9.4], [0, -11.4], [6.2, -9.4], [10.6, -3.9], [9.7, 4.1], [4.3, 7.4]][i % 9]; [x, z] = f; x *= min(1.16, max(1, W / H / 1.5)); }
      P[r.place].tag.classList.toggle('low-r', !tall && z > 5 && x < 0); P[r.place].tag.classList.toggle('low-l', !tall && z > 5 && x > 0);
      P[r.place].at.set(x, 0, z); P[r.place].g.position.set(x, 0, z);
    });
    for (const { m, place } of paths) { const p = P[place].at, d = hypot(p.x, p.z), l = d - HUB - RAD; m.scale.set(l, 1, 1); m.material.uniforms.len.value = l; m.rotation.y = Math.atan2(-p.z, p.x); const k = (HUB + l / 2) / d; m.position.set(p.x * k, 0.03, p.z * k); }
    const pts = [], sx = tall ? 6.6 : 10.6, sz = tall ? 13 : 8.4;
    seed = 5;
    for (let z = -40; z < 26; z += 0.36) for (let x = -40; x < 40; x += 0.36) {
      const X = x + (rnd() - 0.5) * 0.16, Z = z + (rnd() - 0.5) * 0.16, e = hypot(X / sx, Z / sz);
      if (hypot(X, Z) > 45 || (e > 3.4 && rnd() < 0.4)) continue;
      let near = false; for (const k in P) { const q = P[k]; if (hypot(X - q.at.x, Z - q.at.z) < q.R * 1.04) { near = true; break; } }
      if (near) continue;
      const up = smooth(1.35, 2.5, e), front = 1 - 0.8 * smooth(4, 16, Z);
      pts.push(V(X, up * front * max(0, 3 + 2.6 * noise(X, Z)) + 0.03 * noise(X * 3, Z * 3), Z));
    }
    ground.geometry.dispose(); ground.geometry = new THREE.BufferGeometry().setFromPoints(pts); ground.frustumCulled = false;
    ground.geometry.setAttribute('seen', new THREE.BufferAttribute(new Float32Array(pts.length).fill(-1), 1));
    bound = [sx, sz];
  }
  const q3 = V(0, 0, 0);
  function aim(c) {
    camera.position.set(c.x + c.d * cos(c.el) * sin(c.yaw), c.y + c.d * sin(c.el), c.z + c.d * cos(c.el) * cos(c.yaw));
    camera.lookAt(c.x, c.y, c.z); camera.updateMatrixWorld();
  }
  function fit() {
    const pts = []; for (const k in P) { const { at, R } = P[k]; for (const s of [-1, 1]) pts.push([at.x + s * R, 0, at.z]); pts.push([at.x, 0, at.z + R + (tall ? 1 : 0.7)], [at.x, k === 'now' ? 3.8 : 2.5, at.z]); }
    home = { x: 0, y: 0, z: 0, yaw: 0, el: tall ? 0.95 : 0.66, d: 30 };
    camera.clearViewOffset();
    const room = (H - inset.t - inset.b) / H; let lo = 8, hi = 90, a = 0, b = 0;
    for (let i = 0; i < 22; i++) {
      home.d = (lo + hi) / 2; aim(home); let mx = 0; a = 9; b = -9;
      for (const p of pts) { q3.set(...p).project(camera); mx = max(mx, abs(q3.x)); a = min(a, q3.y); b = max(b, q3.y); }
      if (mx > (tall ? 0.87 : 0.94) || (b - a) / 2 > room * (H < 500 ? 0.9 : 0.97)) lo = home.d; else hi = home.d;
    }
    shift = (b + a) / 2 * H / 2 - (inset.b - inset.t) / 2;   // slide the picture so it sits between the header and the room bar
  }
  function offset() { camera.setViewOffset(W, H, 0, -shift, W, H); }
  function size(force) {
    const cs = getComputedStyle(document.documentElement), w = innerWidth, h = innerHeight;
    if (!force && w === W && h === H) return;
    const was = tall;
    W = w; H = h; tall = W / H < 0.95; if (drv && was !== tall) park(true);   // turned the phone: the platforms move, so start over
    const intro = document.querySelector('.m3-intro')?.getBoundingClientRect().bottom || 0;   // the words and links: start below them
    inset = { t: H < 500 ? 56 : tall ? max(150, intro + 30) : max(116, intro + 6), b: (parseFloat(cs.getPropertyValue('--bot')) || 96) + (H < 500 ? -8 : tall ? 30 : 4) };
    camera.aspect = W / H; camera.updateProjectionMatrix();
    if (!drv) arrange();
    fit(); offset(); px();
    if (!tween) Object.assign(cam, home);
  }
  function px() {
    const dpr = min(devicePixelRatio, 1.5, Math.sqrt(2.6e6 / (W * H))) * quality;
    renderer.setPixelRatio(dpr); renderer.setSize(W, H, false);
    uPx.value = (H * dpr) / (2 * Math.tan((camera.fov * PI) / 360));
  }

  /* ---------- looking round ---------- */
  const cam = { ...home }, look = { yaw: 0, el: 0, zoom: 1, x: 0, z: 0 }, ptr = { x: 0, y: 0, px: 0, py: 0 };
  let hot = null, tween = null, raf = 0, last = 0, since = 0, time = 4, open_ = false, busy = false, slow = 0, frames = 0, dirty = true;
  function hover(pl) {
    if (pl === hot) return;
    if (hot) { P[hot].want = 0; P[hot].tag.classList.remove('on'); }
    hot = P[pl] ? pl : null;
    if (hot) { P[hot].want = 1; P[hot].tag.classList.add('on'); }
    root.classList.toggle('pick', !!hot); onHover?.(hot); poke();
  }
  const ray = new THREE.Raycaster(), v2 = new THREE.Vector2();
  function under(x, y) { v2.set((x / W) * 2 - 1, 1 - (y / H) * 2); ray.setFromCamera(v2, camera); for (const h of hit) h.visible = true; const r = ray.intersectObjects(hit, false)[0]; for (const h of hit) h.visible = false; return r?.object.userData.place || null; }
  const cv = renderer.domElement, fingers = new Map(); let grab = null, pinch = 0;
  cv.addEventListener('pointerdown', (e) => {
    if (busy || e.button > 0) return;
    fingers.set(e.pointerId, e); try { cv.setPointerCapture(e.pointerId); } catch {}
    grab = fingers.size === 1 ? { x: e.clientX, y: e.clientY, yaw: look.yaw, el: look.el, moved: false } : null;
    if (fingers.size === 2) { const [a, b] = [...fingers.values()]; pinch = hypot(a.clientX - b.clientX, a.clientY - b.clientY) / look.zoom; }
  });
  cv.addEventListener('pointermove', (e) => {
    if (busy) return;
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, e);
    if (fingers.size === 2) { const [a, b] = [...fingers.values()]; look.zoom = min(2.4, max(0.8, hypot(a.clientX - b.clientX, a.clientY - b.clientY) / pinch)); poke(); return; }
    if (grab) {
      const dx = e.clientX - grab.x, dy = e.clientY - grab.y;
      if (!grab.moved && hypot(dx, dy) < 6) return;
      grab.moved = true; root.classList.add('drag');
      look.yaw = max(-1.1, min(1.1, grab.yaw - dx * 0.0032)); look.el = max(-0.38, min(0.3, grab.el + dy * 0.0026)); poke(); return;
    }
    if (e.pointerType === 'mouse') { ptr.x = (e.clientX / W) * 2 - 1; ptr.y = (e.clientY / H) * 2 - 1; if (!drv) hover(under(e.clientX, e.clientY)); poke(); }
  });
  const lift = (e) => {
    if (!fingers.delete(e.pointerId)) return;
    root.classList.remove('drag');
    const g = grab; grab = null;
    if (!busy && g && !g.moved && e.type === 'pointerup') { const pl = under(e.clientX, e.clientY); if (pl) onPick(pl); }
  };
  cv.addEventListener('pointerup', lift); cv.addEventListener('pointercancel', lift);
  cv.addEventListener('pointerleave', () => { if (!busy && !drv) hover(null); });
  root.addEventListener('wheel', (e) => {
    e.preventDefault(); if (busy) return;
    const z = min(2.6, max(0.8, look.zoom * exp(-max(-60, min(60, e.deltaY)) * (e.ctrlKey ? 0.01 : 0.0022))));
    if (z > look.zoom) {   // zoom toward the cursor
      v2.set((e.clientX / W) * 2 - 1, 1 - (e.clientY / H) * 2); ray.setFromCamera(v2, camera);
      const k = -ray.ray.origin.y / ray.ray.direction.y, u = min(1, (z / look.zoom - 1) * 1.6);
      if (k > 0) { look.x = lerp(look.x, max(-10, min(10, ray.ray.origin.x + ray.ray.direction.x * k)), u); look.z = lerp(look.z, max(-7, min(7, ray.ray.origin.z + ray.ray.direction.z * k)), u); }
    } else { const u = min(1, max(0, (z - 1) / max(0.01, look.zoom - 1))); look.x *= u; look.z *= u; }
    look.zoom = z; poke();
  }, { passive: false });

  /* ---------- drawing ---------- */
  function wantCam() {   // where the camera rests: the overview, your drag and zoom, and a little sway
    const s = reduce ? 0 : 1;
    ptr.px += (ptr.x - ptr.px) * 0.06; ptr.py += (ptr.y - ptr.py) * 0.06;
    if (drv) return { x: drv.x, y: 0.9, z: drv.z, yaw: look.yaw, el: (tall ? 0.78 : 0.52) + look.el * 0.6, d: (tall ? 21 : 15.5) / look.zoom };
    return { x: look.x, y: home.y, z: look.z, yaw: look.yaw + s * (0.035 * sin(time * 0.16) - ptr.px * 0.045), el: home.el + look.el + s * ptr.py * 0.025, d: home.d / look.zoom };
  }
  const close = (pl, d = 5.4, el = 0.3) => { const p = P[pl]; return { x: p.at.x, y: 1.15, z: p.at.z, yaw: 0, el, d }; };
  function mix(a, b, k) { const o = {}; for (const i in a) o[i] = i === 'd' ? exp(lerp(Math.log(a.d), Math.log(b.d), k)) : lerp(a[i], b[i], k); return o; }
  function draw(dt) {
    time += reduce ? 0 : dt; uTime.value = time;
    if (drv) drive(dt); else if (back) comeHome(dt);
    for (const k in P) {
      const p = P[k];
      p.on.value += (p.want - p.on.value) * (reduce ? 1 : 1 - exp(-dt * 7));
      p.lift.position.y = 0.22 * p.on.value + (reduce ? 0 : 0.03 * sin(time * 0.7 + p.ph));
      p.tick?.(time);
    }
    aim(cam); renderer.render(scene, camera);
    for (const k in P) {   // name tags sit at each platform's front edge
      const p = P[k]; q3.set(p.at.x, 0, p.at.z + p.R + 0.02).project(camera);
      p.tag.style.transform = `translate3d(${((q3.x * 0.5 + 0.5) * W).toFixed(1)}px,${((0.5 - q3.y * 0.5) * H).toFixed(1)}px,0) translateX(-50%)`;
    }
  }
  function frame(now) {
    raf = 0; if (!open_) return;
    const gap = min(100, now - last); last = now; since += gap;
    if (!document.hidden) {
      if (tween) {
        const u = min(1, (now - tween.t0) / tween.ms), k = ease(u);
        Object.assign(cam, mix(tween.from, tween.to(), k));
        if (tween.mid && u >= tween.midAt) { const f = tween.mid; tween.mid = null; f(); }
        draw(since / 1000); since = 0;
        if (u >= 1) { const f = tween.done; tween = null; f?.(); }
      } else if (since > 30 || dirty) {
        const w = wantCam(), k = reduce ? 1 : 1 - exp(-since / 130);
        for (const i in w) cam[i] = lerp(cam[i], w[i], k);
        dirty = false; draw(since / 1000); since = 0;   // (driving sets it again: a moving robot gets every frame)
      }
      // struggling? draw fewer pixels
      slow += gap > 26 ? 1 : 0;
      if (++frames >= 45) { if (slow > 25 && quality > 0.5) { quality *= 0.8; px(); } slow = frames = 0; }
    }
    if (open_ && !raf && (!reduce || tween || dirty)) raf = requestAnimationFrame(frame);
  }
  /* ---------- drive: steer the robot round the map; the landscape lights up where its camera looks ----------
     A toy version of the real thing. Nothing runs that wasn't running already while it is parked. */
  let drv = null, back = null, drives = 0;
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); e.className = cls; if (tag === 'button') e.type = 'button'; if (txt) e.textContent = txt; root.append(e); return e; };
  const go = mk('button', 'm3-go', 'Drive the robot'), hud = mk('div', 'm3-hud'), enterBtn = mk('button', 'm3-enter'), stick = mk('div', 'm3-stick');
  go.hidden = true; hud.innerHTML = '<p role="status"></p><p class="m3-num" aria-hidden="true"></p><button type="button">Stop</button>'; stick.innerHTML = '<i></i>'; stick.setAttribute('aria-hidden', 'true');
  const coarse = matchMedia('(pointer:coarse)').matches, hudSay = hud.children[0], hudNum = hud.children[1];
  const keys = new Set(), joy = { x: 0, y: 0, id: null };
  const KEY = { ArrowUp: 'u', ArrowDown: 'd', ArrowLeft: 'l', ArrowRight: 'r', w: 'u', s: 'd', a: 'l', d: 'r', W: 'u', S: 'd', A: 'l', D: 'r' };
  const trail = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: CYAN, transparent: true, opacity: 0.55 })); trail.frustumCulled = false; trail.visible = false; scene.add(trail);
  function takeOff() {
    if (drv || busy || !bot || !open_) return;
    back = null; tween = null;
    const pos = ground.geometry.attributes.position.array, seen = ground.geometry.attributes.seen, inside = [];
    seen.array.fill(-1); seen.needsUpdate = true;
    for (let i = 0; i < seen.count; i++) if (hypot(pos[i * 3] / bound[0], pos[i * 3 + 2] / bound[1]) < 1.45) inside.push(i);
    trail.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(1500 * 3), 3)); trail.geometry.setDrawRange(0, 0); trail.visible = true;
    scene.attach(bot.holder);
    drv = { x: bot.holder.position.x, z: bot.holder.position.z, a: bot.holder.rotation.y - PI, vx: 0, vz: 0, k: 0, scan: 0, inside, n: 0, pts: 0, lx: 1e9, lz: 0, found: new Set(), at: null, roll: 0 };
    Object.assign(look, { yaw: 0, el: 0, zoom: 1, x: 0, z: 0 }); hover(null); drives++;
    root.classList.add('driving'); document.documentElement.classList.add('m3-driving');
    say(coarse ? 'Push the stick to drive' : 'Drive with W A S D or the arrow keys'); count(); go.blur(); poke();
  }
  function park(now) {   // give the robot back to Home; now: without the glide
    if (!drv) return;
    back = { k: 0, x: drv.x, y: bot.holder.position.y, z: drv.z, a: drv.a + PI, s: bot.holder.scale.x, d: 1 }; drv = null; keys.clear(); joy.x = joy.y = 0; joy.id = null; stick.firstChild.style.transform = '';
    root.classList.remove('driving'); document.documentElement.classList.remove('m3-driving'); enterBtn.classList.remove('on'); hover(null);
    Object.assign(look, { yaw: 0, el: 0, zoom: 1, x: 0, z: 0 });
    if (now) comeHome(9);
    poke();
  }
  function comeHome(dt) {
    const b = back; b.k = min(1, b.k + dt / 1.5); const k = ease(b.k), h = bot.holder;
    let turn = 1.15 - b.a; turn = Math.atan2(sin(turn), cos(turn));
    h.position.set(b.x * (1 - k), lerp(b.y, 0.25, k), b.z * (1 - k)); h.rotation.y = b.a + turn * k; h.scale.setScalar(lerp(b.s, BOT, k));
    bot.stow = 1 - k; ground.material.uniforms.drive.value = 1 - k; trail.material.opacity = 0.55 * (1 - k); dirty = true;
    if (b.k === 1) { back = null; trail.visible = false; trail.material.opacity = 0.55; bot.home.add(h); h.position.set(0, 0, 0); h.rotation.y = 1.15; h.scale.setScalar(BOT); }
  }
  const say = (t) => { if (hudSay.textContent !== t) hudSay.textContent = t; };
  function count() { const n = rooms.length - 1; hudNum.textContent = `Mapped ${Math.round((100 * drv.n) / drv.inside.length)}%   Rooms ${drv.found.size}/${n}`; }
  function drive(dt) {   // d.a is the way it's heading; the model's own front (arms, camera) is its -x side, hence the half turn
    const d = drv, h = bot.holder, dt1 = min(dt, 0.1);
    d.k = min(1, d.k + dt1 / 1.1); const k = ease(d.k);
    let ix = joy.x + (keys.has('r') ? 1 : 0) - (keys.has('l') ? 1 : 0), iy = -joy.y + (keys.has('u') ? 1 : 0) - (keys.has('d') ? 1 : 0);
    const m = hypot(ix, iy); if (m > 1) { ix /= m; iy /= m; }
    // the way you push is the way it goes on screen
    const c = cos(cam.yaw), s = sin(cam.yaw), V0 = 4.1 * k, e = 1 - exp(-dt1 * 4.5);
    d.vx += ((ix * c - iy * s) * V0 - d.vx) * e; d.vz += ((-ix * s - iy * c) * V0 - d.vz) * e;
    const v = hypot(d.vx, d.vz);
    if (m > 0.05 && v > 0.1) { let t = Math.atan2(-d.vz, d.vx) - d.a; t = Math.atan2(sin(t), cos(t)); d.a += t * (1 - exp(-dt1 * 6)); }
    d.x += d.vx * dt1; d.z += d.vz * dt1;
    const q = hypot(d.x / bound[0], d.z / bound[1]); if (q > 1.4) { d.x *= 1.4 / q; d.z *= 1.4 / q; }   // the hills begin here
    let y = 0.03, at = null, bd = 1e9;
    for (const n in P) {
      const p = P[n], dx = d.x - p.at.x, dz = d.z - p.at.z, r = hypot(dx, dz);
      if (n !== 'now' && r < 1.72) { const f = 1.72 / (r || 1); d.x = p.at.x + dx * f; d.z = p.at.z + dz * f; }   // the model stands there
      y = max(y, (0.245 + p.lift.position.y) * smooth(p.R + 0.3, p.R - 0.1, r));
      if (n !== 'now' && r < p.R + 1.1 && r < bd) { bd = r; at = n; }
    }
    d.roll -= v * dt1 * 6; bot.R.setJoint('left_wheel_joint', d.roll); bot.R.setJoint('right_wheel_joint', d.roll);
    h.position.set(d.x, d.k < 1 ? lerp(h.position.y, y, k) : y, d.z); h.rotation.y = d.a + PI; h.scale.setScalar(lerp(BOT, 1.45, k)); bot.stow = k; ground.material.uniforms.drive.value = k;
    if (hypot(d.x - d.lx, d.z - d.lz) > 0.16 && d.pts < 1500) { const t = trail.geometry.attributes.position; t.setXYZ(d.pts++, d.x, 0.06 + (y > 0.05 ? y : 0), d.z); t.needsUpdate = true; trail.geometry.setDrawRange(0, d.pts); d.lx = d.x; d.lz = d.z; }
    // one depth-camera frame: 87 degrees wide, a dozen times a second
    d.scan += dt1;
    if (d.scan > 0.08) {
      d.scan = 0; const g = ground.geometry.attributes, pos = g.position.array, sn = g.seen.array, yaw = d.a + bot.pan, fx = cos(yaw), fz = -sin(yaw), t = reduce ? time - 9 : time; let hit1 = false;
      for (let i = 0; i < sn.length; i++) {
        if (sn[i] >= 0) continue;
        const dx = pos[i * 3] - d.x, dz = pos[i * 3 + 2] - d.z; if (dx > 6.2 || dx < -6.2 || dz > 6.2 || dz < -6.2) continue;
        const r = hypot(dx, dz); if (r < 6.2 && (r < 1 || (dx * fx + dz * fz) / r > 0.725)) { sn[i] = max(0, t); hit1 = true; }
      }
      if (hit1) { g.seen.needsUpdate = true; d.n = 0; for (const i of d.inside) if (sn[i] >= 0) d.n++; count(); }
    }
    if (at !== d.at) {
      d.at = at; hover(at); enterBtn.classList.toggle('on', !!at);
      if (at) { const n = P[at].r.name; enterBtn.textContent = coarse ? `Enter ${n}` : `Enter ${n} ↵`; const fresh = !d.found.has(at); d.found.add(at); P[at].tag.classList.add('found'); count(); say(d.found.size === rooms.length - 1 && fresh ? 'You found every room' : `${fresh ? 'Found' : 'At'} ${n}`); }
      else say(d.found.size === rooms.length - 1 ? 'Every room found. Keep mapping, or go into one' : 'A toy version of my real robot’s job: map the place, then find your way');
    }
    if (v > 0.02 || m > 0.05 || d.k < 1) dirty = true;
  }
  go.addEventListener('click', takeOff); hud.lastChild.addEventListener('click', () => { park(); go.focus({ preventScroll: true }); }); enterBtn.addEventListener('click', () => drv?.at && onPick(drv.at));
  addEventListener('keydown', (e) => {
    if (!drv || busy || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return;
    if (KEY[e.key]) { keys.add(KEY[e.key]); poke(); }
    else if (e.key === 'Escape') { park(); go.focus({ preventScroll: true }); }
    else if (e.key === 'Enter' && drv.at && !e.target.closest?.('button, a')) onPick(drv.at);
    else return;
    e.preventDefault(); e.stopPropagation();
  }, true);
  addEventListener('keyup', (e) => { if (KEY[e.key]) keys.delete(KEY[e.key]); }); addEventListener('blur', () => keys.clear());
  stick.addEventListener('pointerdown', (e) => { joy.id = e.pointerId; try { stick.setPointerCapture(e.pointerId); } catch {} push(e); });
  function push(e) {
    if (e.pointerId !== joy.id) return;
    const b = stick.getBoundingClientRect(), R = b.width / 2; let x = (e.clientX - b.left - R) / (R * 0.7), y = (e.clientY - b.top - R) / (R * 0.7); const m = hypot(x, y); if (m > 1) { x /= m; y /= m; }
    joy.x = x; joy.y = y; stick.firstChild.style.transform = `translate(${(x * R * 0.6).toFixed(1)}px,${(y * R * 0.6).toFixed(1)}px)`; poke();
  }
  stick.addEventListener('pointermove', push);
  for (const t of ['pointerup', 'pointercancel']) stick.addEventListener(t, (e) => { if (e.pointerId === joy.id) { joy.id = null; joy.x = joy.y = 0; stick.firstChild.style.transform = ''; } });

  function poke() { dirty = true; if (open_ && !raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }

  robotIn = () => { go.hidden = false; poke(); dispatchEvent(new Event('map:up')); };
  size(true); aim(home);
  addEventListener('resize', () => { if (open_) { size(); poke(); } });

  api = {
    poke, hover, get hot() { return hot; }, get isOpen() { return open_; }, get driving() { return !!drv; }, drive: takeOff, park,
    // pull back out of a room; covered() runs once the scene hides the page. still: just fade in on the whole map
    open(from, covered, still) {
      size(); root.hidden = false; root.classList.remove('leave'); busy = true; open_ = true; hover(null);
      Object.assign(look, { yaw: 0, el: 0, zoom: 1, x: 0, z: 0 }); Object.assign(ptr, { x: 0, y: 0, px: 0, py: 0 });
      void root.offsetWidth; root.classList.add('show');
      const end = () => { busy = false; root.classList.add('ready'); };
      if (reduce || still) { tween = null; Object.assign(cam, home); slow = frames = 0; covered(); end(); poke(); return; }
      Object.assign(cam, close(from, 5, 0.34)); slow = frames = 0; last = performance.now(); since = 0;
      setTimeout(covered, 380);
      tween = { from: { ...cam }, to: wantCam, t0: last + 160, ms: 1900, midAt: 0.72, mid: () => root.classList.add('ready'), done: end };
      tween.t0 = last; poke();
    },
    // dive into a room; reveal() runs as the scene starts to fade off the page
    enter(pl, reveal, done) {
      busy = true; hover(pl); root.classList.remove('ready');
      const shut = () => { park(true); open_ = false; tween = null; cancelAnimationFrame(raf); raf = 0; root.hidden = true; root.classList.remove('show', 'leave'); hover(null); busy = false; done?.(); };
      if (reduce) { reveal(); shut(); return; }
      P[pl].want = 0.25;   // ease the glow off as we get near
      const to = close(pl, 5, 0.2);
      tween = { from: { ...cam }, to: () => to, t0: performance.now(), ms: 1350, midAt: 0.74, mid: () => { reveal(); root.classList.add('leave'); }, done: () => setTimeout(shut, 120) };
      poke();
    },
    // a still of the scene, for the rooms' own backdrops (drawn once)
    still(w, h, view, only) {
      const was = { W, H }, t = time, vis = [];
      if (only) for (const o of scene.children) { vis.push([o, o.visible]); o.visible = o === P[only].g; }
      camera.clearViewOffset(); camera.aspect = w / h; camera.updateProjectionMatrix();
      renderer.setPixelRatio(1); renderer.setSize(w, h, false); uPx.value = h / (2 * Math.tan((camera.fov * PI) / 360));
      const v = typeof view === 'function' ? view(P) : view; aim(v); ground.material.uniforms.calm.value = v.calm || 0; uTime.value = t; for (const k in P) P[k].tick?.(t);
      renderer.render(scene, camera); ground.material.uniforms.calm.value = 0;
      const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(cv, 0, 0);
      for (const [o, s] of vis) o.visible = s;
      camera.aspect = was.W / was.H; camera.updateProjectionMatrix(); offset(); px(); poke();
      return c;
    },
    dbg: { bot: () => bot, drv: () => drv, keys, P, cam, look, scene, camera, renderer, draw, home: () => home },
  };
  return api;
}

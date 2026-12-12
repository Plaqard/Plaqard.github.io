import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const el = document.getElementById('hero-3d');
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const ACCENT = 0xffcf5c;

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.localClippingEnabled = true;
// drafting reveal: the drawing builds up from the floor
const draft = new THREE.Plane(new THREE.Vector3(0, -1, 0), reduce ? 9 : 0);
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
el.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 40);
camera.position.set(-2.1, 1.35, 1.55);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(-0.12, 0.62, 0.05);
controls.enableZoom = false;
controls.enablePan = false;
controls.enableDamping = true;
controls.autoRotate = false;
controls.minPolarAngle = 0.6;
controls.maxPolarAngle = 1.55;

scene.add(new THREE.HemisphereLight(0xf4f0ff, 0x0d0b14, 1.6));
const key = new THREE.DirectionalLight(0xffffff, 2.4);
key.position.set(-2, 3, 2);
key.castShadow = true;
key.shadow.mapSize.set(1024, 1024);
Object.assign(key.shadow.camera, { left: -1, right: 1, top: 1, bottom: -1, near: 0.5, far: 8 });
scene.add(key);
const rim = new THREE.DirectionalLight(0xd2c6ff, 0.8);
rim.position.set(2, 1.5, -2);
scene.add(rim);

const ground = new THREE.GridHelper(4.8, 48, 0xf3f8ff, 0xf3f8ff); // 10 cm squares, the size of the room
ground.material.transparent = true;
ground.material.opacity = 0.18;
scene.add(ground);

function resize() {
  const w = el.clientWidth, h = el.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(el);
resize();

const [gltf, demo] = await Promise.all([
  new GLTFLoader().loadAsync('assets/xlerobot-rig.glb?v=8'),
  fetch('assets/xlerobot-demo.json?v=14').then((r) => r.json()),
]);
const robot = gltf.scene;
scene.add(robot);

// blueprint look: translucent blue solids with white drafted edges
const fillMat = new THREE.MeshBasicMaterial({ color: 0x2a6fb5, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide, clippingPlanes: [draft] });
const edgeMat = new THREE.LineBasicMaterial({ color: 0xf3f8ff, transparent: true, opacity: 0.85, clippingPlanes: [draft] });
function blueprint(o) {
  o.material = fillMat;
  o.castShadow = false;
  o.add(new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 28), edgeMat));
}
robot.traverse((o) => { if (o.isMesh) blueprint(o); });

// joints
const J = {};
for (const [name, j] of Object.entries(demo.joints)) {
  const node = robot.getObjectByName(j.node);
  if (node) J[name] = { node, axis: new THREE.Vector3(...j.axis), base: node.quaternion.clone() };
}
const tmpQ = new THREE.Quaternion();
function setJoint(name, q) {
  const j = J[name];
  if (!j) return;
  j.node.quaternion.copy(j.base).multiply(tmpQ.setFromAxisAngle(j.axis, q));
}
// left arm and head stay at rest
const REST_L = { Rotation_L: 1.57, Pitch_L: 3.3, Elbow_L: 3.0, Wrist_Pitch_L: 0.8 };
for (const [k, v] of Object.entries(REST_L)) setJoint(k, v);

// ---------- the room: tables, walls and furniture live in the robot's own (ROS, z-up) frame ----------
const world = robot.getObjectByName('world');
const ROOM = demo.room, TB = demo.table, tz = TB.z;
function block3(sx, sy, sz, x, y, z, parent) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz));
  m.position.set(x, y, z);
  blueprint(m);
  parent.add(m);
  return m;
}
function makeTable(t, parent) {
  const g = new THREE.Group();
  g.position.set(t.c[0], t.c[1], 0);
  g.rotation.z = t.yaw;
  const hw = TB.w / 2, hd = TB.d / 2;
  block3(TB.w, TB.d, TB.top, 0, 0, tz - TB.top / 2, g);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) block3(TB.leg, TB.leg, tz - TB.top, sx * (hw - 0.015), sy * (hd - 0.015), (tz - TB.top) / 2, g);
  parent.add(g);
  return g;
}
makeTable(ROOM.tables[0], world);          // table A: always there; the arm demos happen here
const room = new THREE.Group();            // the rest only exists in the driving demos
world.add(room);
ROOM.tables.slice(1).forEach((t) => makeTable(t, room));
{
  const [x0, x1, y0, y1] = ROOM.bounds, t = 0.06, wh = ROOM.wall_h;
  block3(t, y1 - y0 + 2 * t, wh, x0 - t / 2, (y0 + y1) / 2, wh / 2, room);
  block3(t, y1 - y0 + 2 * t, wh, x1 + t / 2, (y0 + y1) / 2, wh / 2, room);
  block3(x1 - x0, t, wh, (x0 + x1) / 2, y0 - t / 2, wh / 2, room);
  block3(x1 - x0, t, wh, (x0 + x1) / 2, y1 + t / 2, wh / 2, room);
  for (const bx of ROOM.boxes) block3(bx.s[0], bx.s[1], bx.h, bx.c[0], bx.c[1], bx.h / 2, room);
}

// ---------- the base: drive the floating joint; wheels turn to match the distance travelled ----------
const baseNode = robot.getObjectByName('J_joint_0');
const chassis = robot.getObjectByName('chassis');
const base0 = { p: baseNode.position.clone(), q: baseNode.quaternion.clone() };
const BASE = demo.base, yawQ = new THREE.Quaternion(), ZUP = new THREE.Vector3(0, 0, 1);
const bpose = [0, 0, 0], wheel = { l: 0, r: 0 };
function setBase(x, y, a) {
  // wheel travel: axle-midpoint motion along the base's x, plus the turn
  const ca = Math.cos(bpose[2]), sa = Math.sin(bpose[2]);
  const ax0 = bpose[0] + ca * BASE.axle, ay0 = bpose[1] + sa * BASE.axle;
  const ax1 = x + Math.cos(a) * BASE.axle, ay1 = y + Math.sin(a) * BASE.axle;
  const fwd = (ax1 - ax0) * ca + (ay1 - ay0) * sa;
  const da = Math.atan2(Math.sin(a - bpose[2]), Math.cos(a - bpose[2]));
  wheel.l += (fwd - BASE.wheel_y * da) / BASE.wheel_r;
  wheel.r += (fwd + BASE.wheel_y * da) / BASE.wheel_r;
  bpose[0] = x; bpose[1] = y; bpose[2] = a;
  baseNode.position.set(base0.p.x + x, base0.p.y + y, base0.p.z);
  baseNode.quaternion.copy(yawQ.setFromAxisAngle(ZUP, a)).multiply(base0.q);
  setJoint('left_wheel_joint', wheel.l);
  setJoint('right_wheel_joint', wheel.r);
}

const headCam = robot.getObjectByName('head_camera_link');

// ---------- the map: an occupancy grid the depth camera fills in, as in SLAM ----------
const RES = 0.025, [mx0, mx1, my0, my1] = ROOM.bounds;
const MW = Math.round((mx1 - mx0) / RES), MH = Math.round((my1 - my0) / RES);
const occ = new Uint8Array(MW * MH), seen = new Uint8Array(MW * MH);
const footprint = (x0, x1, y0, y1) => {
  for (let r = 0; r < MH; r++) for (let c = 0; c < MW; c++) {
    const x = mx0 + (c + 0.5) * RES, y = my1 - (r + 0.5) * RES;
    if (x > x0 && x < x1 && y > y0 && y < y1) occ[r * MW + c] = 1;
  }
};
for (const bx of ROOM.boxes) footprint(bx.c[0] - bx.s[0] / 2, bx.c[0] + bx.s[0] / 2, bx.c[1] - bx.s[1] / 2, bx.c[1] + bx.s[1] / 2);
for (const t of ROOM.tables) footprint(t.c[0] - TB.w / 2, t.c[0] + TB.w / 2, t.c[1] - TB.d / 2, t.c[1] + TB.d / 2);
const mapCanvas = document.createElement('canvas');
mapCanvas.width = MW; mapCanvas.height = MH;
const mctx = mapCanvas.getContext('2d'), mimg = mctx.createImageData(MW, MH);
const mapTex = new THREE.CanvasTexture(mapCanvas);
mapTex.magFilter = THREE.NearestFilter; mapTex.minFilter = THREE.LinearFilter;
mapTex.colorSpace = THREE.SRGBColorSpace;
const mapMat = new THREE.MeshBasicMaterial({ map: mapTex, transparent: true, opacity: 0, depthWrite: false, clippingPlanes: [draft] });
const mapPlane = new THREE.Mesh(new THREE.PlaneGeometry(mx1 - mx0, my1 - my0), mapMat);
mapPlane.position.set((mx0 + mx1) / 2, (my0 + my1) / 2, 0.004);
world.add(mapPlane);
const FREE = [110, 175, 255, 90], WALL = [243, 248, 255, 235];
function mark(i, v) {
  if (seen[i] === v || seen[i] === 2) return false;
  seen[i] = v;
  mimg.data.set(v === 2 ? WALL : FREE, i * 4);
  return true;
}
function clearMap() { seen.fill(0); mimg.data.fill(0); mctx.putImageData(mimg, 0, 0); mapTex.needsUpdate = true; }
const FOV = THREE.MathUtils.degToRad(87), RANGE = 2.6, RAYS = 48; // depth camera: 87 deg wide, mapped to 2.6 m
const cp = new THREE.Vector3(), cf = new THREE.Vector3();
function scan() {
  headCam.updateWorldMatrix(true, false);
  world.worldToLocal(headCam.getWorldPosition(cp));
  cf.setFromMatrixColumn(headCam.matrixWorld, 0).transformDirection(world.matrixWorld.clone().invert());
  const yaw = Math.atan2(cf.y, cf.x);
  let changed = false;
  for (let k = 0; k < RAYS; k++) {
    const a = yaw + FOV * (k / (RAYS - 1) - 0.5), dx = Math.cos(a), dy = Math.sin(a);
    let prev = -1;
    for (let s = 0.25; s < RANGE; s += RES * 0.7) {
      const c = Math.floor((cp.x + dx * s - mx0) / RES), r = Math.floor((my1 - (cp.y + dy * s)) / RES);
      if (c < 0 || r < 0 || c >= MW || r >= MH) { if (prev >= 0) changed = mark(prev, 2) || changed; break; } // the wall
      const i = r * MW + c;
      if (occ[i]) { changed = mark(i, 2) || changed; break; }
      if (i !== prev) changed = mark(i, 1) || changed;
      prev = i;
    }
  }
  if (changed) { mctx.putImageData(mimg, 0, 0); mapTex.needsUpdate = true; }
}

// the depth camera's view: a faint pyramid from the head, shown while mapping
const cone = new THREE.Group();
{
  const L = 0.9, w = L * Math.tan(FOV / 2), v = L * Math.tan(THREE.MathUtils.degToRad(29));
  const P = [[0, 0, 0], [L, w, v], [L, -w, v], [L, -w, -v], [L, w, -v]].map((p) => new THREE.Vector3(...p));
  const tri = [0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1].map((i) => P[i]);
  const coneMat = new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false, clippingPlanes: [draft] });
  cone.add(new THREE.Mesh(new THREE.BufferGeometry().setFromPoints(tri), coneMat));
  const ln = [0, 1, 0, 2, 0, 3, 0, 4, 1, 2, 2, 3, 3, 4, 4, 1].map((i) => P[i]);
  cone.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ln),
    new THREE.LineBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.6, clippingPlanes: [draft] })));
  cone.visible = false;
  headCam.add(cone);
}

// the planned route (as Nav2 would draw it), shown ahead of each drive in the fetch demo
const routeMat = new THREE.LineDashedMaterial({ color: ACCENT, dashSize: 0.05, gapSize: 0.035, transparent: true, opacity: 0, clippingPlanes: [draft] });
const route = new THREE.Line(new THREE.BufferGeometry(), routeMat);
world.add(route);
function showRoute(paths) {
  const pts = [];
  for (const p of paths) for (const [x, y, a] of p) pts.push(new THREE.Vector3(x + Math.cos(a) * BASE.axle, y + Math.sin(a) * BASE.axle, 0.012));
  route.geometry.dispose();
  route.geometry = new THREE.BufferGeometry().setFromPoints(pts);
  route.computeLineDistances();
}

// ---------- tasks: plain data from tools/plan_tasks.py, checked by tools/check_tasks.py ----------
const Z = new THREE.Vector3(0, 0, 1);
const clamp = THREE.MathUtils.clamp;
const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const jaw = robot.getObjectByName('Fixed_Jaw_2');
const GRASP = new THREE.Vector3(...demo.grasp);
const OPEN = demo.jaw_open, CLOSED = demo.jaw_closed;
const POSES = demo.poses, REST = demo.rest, VARS = demo.vars, PATHS = demo.paths;
const qOf = (name) => (name === 'rest' ? REST : POSES[name]);
function setPose(q, j) {
  q.forEach((x, i) => setJoint(VARS[i], x));
  setJoint('Jaw_R', CLOSED + (OPEN - CLOSED) * j);
}

// blocks: solid highlight colour with dark drafted edges, so a stack reads as separate blocks
const blockMat = new THREE.MeshBasicMaterial({ color: ACCENT, clippingPlanes: [draft] });
const blockEdge = new THREE.LineBasicMaterial({ color: 0x0f3561, clippingPlanes: [draft] });
const tasks = demo.tasks.map((t) => {
  const group = new THREE.Group();
  world.add(group);
  const props = {};
  for (const p of t.props) {
    const geo = new THREE.BoxGeometry(p.size, p.size, p.size);
    const mesh = new THREE.Mesh(geo, blockMat);
    mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), blockEdge));
    group.add(mesh);
    props[p.id] = { mesh, home: p };
  }
  return { ...t, group, props, mix: 0 };
});
function resetProps(task) {
  for (const { mesh, home } of Object.values(task.props)) {
    task.group.add(mesh);
    mesh.position.set(...home.pos);
    mesh.quaternion.setFromAxisAngle(Z, home.yaw);
  }
}

// the loop: each task's keys, then back to rest, where the next task's blocks draw in
const seq = [];
tasks.forEach((t, ti) => {
  t.keys.forEach((k) => seq.push({ ...k, task: ti }));
  seq.push({ pose: 'rest', jaw: 0, t: 2.2, task: ti, end: true });
});
let cur = 0, fromQ = REST.slice(), fromJaw = 0, elapsed = 0, active = 0, held = null;
const sheet = [...document.querySelectorAll('.titleblock dt')].find((d) => d.textContent.trim() === 'Sheet')?.nextElementSibling;
function startTask(ti) {
  active = ti;
  resetProps(tasks[ti]);
  if (tasks[ti].map === 'build') clearMap();
  flyTo(tasks[ti].view);
  if (sheet) sheet.textContent = tasks[ti].sheet;
  el.setAttribute('aria-label', `3D model of the XLeRobot ${tasks[ti].label}. Drag to look around.`);
}

// a released block settles flat on its target in a fifth of a second (the checker keeps this tiny)
const settles = [];
const xa = new THREE.Vector3();
function settle(mesh, at) {
  xa.set(1, 0, 0).applyQuaternion(mesh.quaternion);
  settles.push({ mesh, p0: mesh.position.clone(), q0: mesh.quaternion.clone(), p1: new THREE.Vector3(...at),
    q1: new THREE.Quaternion().setFromAxisAngle(Z, Math.atan2(xa.y, xa.x)), u: 0 });
}
function settleStep(dt) {
  for (let i = settles.length - 1; i >= 0; i--) {
    const s = settles[i];
    s.u = Math.min(1, s.u + dt / 0.2);
    s.mesh.position.lerpVectors(s.p0, s.p1, ease(s.u));
    s.mesh.quaternion.slerpQuaternions(s.q0, s.q1, ease(s.u));
    if (s.u >= 1) settles.splice(i, 1);
  }
}

function step(dt) {
  const k = seq[cur];
  elapsed += dt;
  const u = ease(clamp(elapsed / k.t, 0, 1));
  const qb = qOf(k.pose);
  // straight moves pass through in-between poses (k.via), so the fingers don't bow sideways
  const path = k.via ? [fromQ, ...k.via.map(qOf), qb] : [fromQ, qb];
  const m = path.length - 1, s = Math.min(u * m, m - 1e-9), i0 = Math.floor(s), f = s - i0;
  setPose(path[i0].map((x, i) => x + (path[i0 + 1][i] - x) * f), fromJaw + (k.jaw - fromJaw) * u);
  if (k.drive) {
    // drive paths are sampled in time (with their own speed-up and slow-down), so play them linearly
    const P = PATHS[k.drive], pm = P.length - 1, ps = Math.min(clamp(elapsed / k.t, 0, 1) * pm, pm - 1e-9), j0 = Math.floor(ps), pf = ps - j0;
    setBase(...P[j0].map((x, i) => x + (P[j0 + 1][i] - x) * pf));
  }
  if (elapsed < k.t) return;
  fromQ = qb.slice(); fromJaw = k.jaw; elapsed = 0;
  const task = tasks[k.task];
  if (k.grab) { robot.updateMatrixWorld(true); held = task.props[k.grab]; jaw.attach(held.mesh); }
  if (k.drop && held) { task.group.attach(held.mesh); settle(held.mesh, k.at); held = null; }
  cur = (cur + 1) % seq.length;
  if (k.end) startTask(seq[cur].task);
  keyStart();
}
// before a run of drive keys in a task that keeps its map, draw the planned route; hide it after
let routeOn = false;
function keyStart() {
  const k = seq[cur], prev = seq[(cur - 1 + seq.length) % seq.length];
  if (k.drive && !prev.drive && tasks[k.task].map === 'keep') {
    const run = [];
    for (let i = cur; seq[i] && seq[i].drive; i++) run.push(PATHS[seq[i].drive]);
    showRoute(run);
    routeOn = true;
  }
  if (!k.drive) routeOn = false;
}
// swap: the finished task's blocks shrink away while the next task's grow in place
function mixStep(dt) {
  if (tasks[active].map === 'build' && fx.map > 0.5) scan();
  tasks.forEach((t, i) => {
    t.mix = clamp(t.mix + (i === active ? dt : -dt) * 1.8, 0, 1);
    const e = Math.max(0.001, ease(t.mix));
    for (const { mesh } of Object.values(t.props)) mesh.scale.setScalar(e);
    t.group.visible = t.mix > 0;
  });
  const T = tasks[active];
  const toward = (v, on, rate) => clamp(v + (on ? dt : -dt) * rate, 0, 1);
  fx.room = toward(fx.room, T.view !== 'table', 0.9);
  fx.map = toward(fx.map, !!T.map, 1.2);
  fx.cone = toward(fx.cone, T.head === 'scan', 1.5);
  fx.route = toward(fx.route, routeOn, 2.5);
  room.scale.z = Math.max(0.001, ease(fx.room));
  room.visible = fx.room > 0;
  mapMat.opacity = ease(fx.map);
  mapPlane.visible = fx.map > 0;
  cone.visible = fx.cone > 0;
  cone.children[0].material.opacity = 0.1 * fx.cone;
  cone.children[1].material.opacity = 0.6 * fx.cone;
  routeMat.opacity = 0.9 * fx.route;
  route.visible = fx.route > 0;
}
const fx = { room: 0, map: 0, cone: 0, route: 0 };

// ---------- the head (with its depth camera) looks at the cursor, otherwise at its own gripper ----------
const pointer = new THREE.Vector2(), look = new THREE.Vector3(), hp = new THREE.Vector3(), mid = new THREE.Vector3();
const ray = new THREE.Raycaster(), plane = new THREE.Plane();
let lastPointer = -1e9, pan = 0, tilt = 0.4;
addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  const r = el.getBoundingClientRect();
  pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  lastPointer = performance.now();
}, { passive: true });
let scanT = 0;
function headStep(dt, now) {
  const k = 1 - Math.exp(-dt * 4);
  if (tasks[active].head === 'scan') {
    // mapping: sweep the depth camera side to side, angled down at the floor ahead
    scanT += dt;
    const tp = 0.7 * Math.sin(scanT * 0.8);
    pan += (tp - pan) * k;
    tilt += (0.32 - tilt) * k;
    setJoint('head_pan_joint', pan);
    setJoint('head_tilt_joint', tilt);
    return;
  }
  if (now - lastPointer < 2500) {
    // a plane halfway between the robot and the viewer, so the head turns toward the visitor's cursor
    ray.setFromCamera(pointer, camera);
    mid.copy(controls.target).lerp(camera.position, 0.5);
    plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(hp).negate(), mid);
    if (!ray.ray.intersectPlane(plane, look)) return;
  } else {
    jaw.localToWorld(look.copy(GRASP));
  }
  chassis.worldToLocal(look);                         // in the base's frame, wherever it has driven
  chassis.worldToLocal(headCam.getWorldPosition(hp));
  const d = look.sub(hp);
  const tp = Math.atan2(-d.y, -d.x);                    // pan 0 faces the robot's forward (-x)
  const tt = Math.atan2(-d.z, Math.hypot(d.x, d.y));    // positive tilt looks down
  pan += Math.atan2(Math.sin(tp - pan), Math.cos(tp - pan)) * k;
  tilt += (clamp(tt, -0.7, 1.4) - tilt) * k;
  setJoint('head_pan_joint', clamp(pan, -2.4, 2.4));
  setJoint('head_tilt_joint', tilt);
}

// ---------- camera: close on the table for the arm demo, pulled back over the room for driving ----------
const VIEW_TABLE = { pos: camera.position.clone(), target: controls.target.clone() };
const ROOM_DIR = new THREE.Vector3(-1.5, 2.1, 1.45).normalize();
const followP = new THREE.Vector3(), tmpV = new THREE.Vector3();
function viewFor(name) {
  if (name === 'table') return VIEW_TABLE;
  const fit = Math.max(1, 0.95 / camera.aspect) ** 0.85;                      // narrow (portrait) frames need more room
  if (name === 'follow') return { pos: followP.clone().addScaledVector(ROOM_DIR, 4.6 * fit), target: followP.clone() };
  const [x0, x1, y0, y1] = ROOM.bounds;
  const target = new THREE.Vector3((x0 + x1) / 2, 0.15, -(y0 + y1) / 2);      // ROS (x, y, z) -> three (x, z, -y)
  return { pos: target.clone().addScaledVector(ROOM_DIR, 10.2 * fit), target };
}
function robotSpot(out) { return chassis.getWorldPosition(out).setY(0.55); }
const fly = { u: 1, from: null, name: 'table', held: false };
function flyTo(name) {
  if (!name || name === fly.name) return;
  fly.name = name;
  fly.from = { pos: camera.position.clone(), target: controls.target.clone() };
  fly.u = 0;
  fly.held = false;
}
controls.addEventListener('start', () => { fly.u = 1; fly.held = true; });   // the visitor took the view: stop steering it
function flyStep(dt) {
  // the follow camera trails the robot smoothly
  const before = tmpV.copy(followP);
  followP.lerp(robotSpot(new THREE.Vector3()), 1 - Math.exp(-dt * 2.5));
  if (fly.held) {
    // keep the visitor's angle, but keep the robot in frame while following
    if (fly.name === 'follow') { const d = before.sub(followP).negate(); camera.position.add(d); controls.target.add(d); }
    return;
  }
  const to = viewFor(fly.name);
  if (fly.u < 1) {
    fly.u = Math.min(1, fly.u + dt / 2.6);
    const e = ease(fly.u);
    camera.position.lerpVectors(fly.from.pos, to.pos, e);
    controls.target.lerpVectors(fly.from.target, to.target, e);
  } else if (fly.name === 'follow') {
    camera.position.copy(to.pos);
    controls.target.copy(to.target);
  }
}

// ---------- start ----------
const qs = new URLSearchParams(location.search);
const freeze = qs.get('pose');
const first = Math.max(0, tasks.findIndex((t) => t.id === qs.get('task')));
cur = seq.findIndex((k) => k.task === first);
robot.updateMatrixWorld(true);
robotSpot(followP);
fly.name = tasks[first].view;
startTask(first);
keyStart();
{ const v = viewFor(fly.name); camera.position.copy(v.pos); controls.target.copy(v.target); }
tasks[first].mix = 1;
fx.room = tasks[first].view !== 'table' ? 1 : 0;
mixStep(0);
setPose(REST, 0);
if (freeze && POSES[freeze]) setPose(POSES[freeze], 0);
else if (reduce) setPose(qOf(tasks[first].keys[0].pose), 1);
elapsed = reduce ? 0 : -2.3; // hold the folded pose while the robot draws in
renderer.compile(scene, camera);

function tick(dt) { step(dt); mixStep(dt); settleStep(dt); headStep(dt, performance.now()); flyStep(dt); }

if (qs.has('debug')) window.__dbg = {
  THREE, camera, controls, world, jaw, tasks, seq, renderer, scene, GRASP, bpose, fx, seen, fly,
  get cur() { return cur; }, get held() { return held; },
  advance(sec) {
    for (let i = 0; i < sec * 60; i++) tick(1 / 60);
    controls.update(); renderer.render(scene, camera);
  },
};

let visible = true;
new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(el);
const clock = new THREE.Clock();
const t0 = performance.now();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (!visible) return;
  if (draft.constant < 9) { const s = (performance.now() - t0) / 1000; draft.constant = s > 2 ? 9 : s * 0.8; }
  if (!reduce && !freeze) tick(dt);
  controls.update();
  renderer.render(scene, camera);
});
el.classList.add('ready');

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
const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 20);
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

const ground = new THREE.GridHelper(2.4, 24, 0xf3f8ff, 0xf3f8ff);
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
  fetch('assets/xlerobot-demo.json?v=12').then((r) => r.json()),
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

// table + props live in the robot's own (ROS, z-up) frame so the solved poses line up
const world = robot.getObjectByName('world');
const tz = demo.table_z;
const tableMat = new THREE.MeshStandardMaterial({ color: 0x1e1b27, roughness: 0.6, metalness: 0.3 });
const table = new THREE.Group();
const top = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.42, 0.025), tableMat);
top.position.set(-0.33, 0.145, tz - 0.0125);
table.add(top);
for (const [x, y] of [[-0.215, -0.055], [-0.445, -0.055], [-0.215, 0.345], [-0.445, 0.345]]) {
  const leg = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, tz - 0.025), tableMat);
  leg.position.set(x, y, (tz - 0.025) / 2);
  table.add(leg);
}
table.traverse((o) => { if (o.isMesh) blueprint(o); });
world.add(table);

// ---------- tasks: plain data from tools/plan_tasks.py, checked by tools/check_tasks.py ----------
const Z = new THREE.Vector3(0, 0, 1);
const clamp = THREE.MathUtils.clamp;
const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const jaw = robot.getObjectByName('Fixed_Jaw_2');
const GRASP = new THREE.Vector3(...demo.grasp);
const OPEN = demo.jaw_open, CLOSED = demo.jaw_closed;
const POSES = demo.poses, REST = demo.rest, VARS = demo.vars;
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
  if (elapsed < k.t) return;
  fromQ = qb.slice(); fromJaw = k.jaw; elapsed = 0;
  const task = tasks[k.task];
  if (k.grab) { robot.updateMatrixWorld(true); held = task.props[k.grab]; jaw.attach(held.mesh); }
  if (k.drop && held) { task.group.attach(held.mesh); settle(held.mesh, k.at); held = null; }
  cur = (cur + 1) % seq.length;
  if (k.end) startTask(seq[cur].task);
}
// swap: the finished task's blocks shrink away while the next task's grow in place
function mixStep(dt) {
  tasks.forEach((t, i) => {
    t.mix = clamp(t.mix + (i === active ? dt : -dt) * 1.8, 0, 1);
    const e = Math.max(0.001, ease(t.mix));
    for (const { mesh } of Object.values(t.props)) mesh.scale.setScalar(e);
    t.group.visible = t.mix > 0;
  });
}

// ---------- the head (with its depth camera) looks at the cursor, otherwise at its own gripper ----------
const headCam = robot.getObjectByName('head_camera_link');
const pointer = new THREE.Vector2(), look = new THREE.Vector3(), hp = new THREE.Vector3(), mid = new THREE.Vector3();
const ray = new THREE.Raycaster(), plane = new THREE.Plane();
let lastPointer = -1e9, pan = 0, tilt = 0.4;
addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  const r = el.getBoundingClientRect();
  pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  lastPointer = performance.now();
}, { passive: true });
function headStep(dt, now) {
  if (now - lastPointer < 2500) {
    // a plane halfway between the robot and the viewer, so the head turns toward the visitor's cursor
    ray.setFromCamera(pointer, camera);
    mid.copy(controls.target).lerp(camera.position, 0.5);
    plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(hp).negate(), mid);
    if (!ray.ray.intersectPlane(plane, look)) return;
    world.worldToLocal(look);
  } else {
    world.worldToLocal(jaw.localToWorld(look.copy(GRASP)));
  }
  world.worldToLocal(headCam.getWorldPosition(hp));
  const d = look.sub(hp);
  const tp = Math.atan2(-d.y, -d.x);                    // pan 0 faces the robot's forward (-x)
  const tt = Math.atan2(-d.z, Math.hypot(d.x, d.y));    // positive tilt looks down
  const k = 1 - Math.exp(-dt * 4);
  pan += Math.atan2(Math.sin(tp - pan), Math.cos(tp - pan)) * k;
  tilt += (clamp(tt, -0.7, 1.4) - tilt) * k;
  setJoint('head_pan_joint', clamp(pan, -2.4, 2.4));
  setJoint('head_tilt_joint', tilt);
}

// ---------- start ----------
const qs = new URLSearchParams(location.search);
const freeze = qs.get('pose');
const first = Math.max(0, tasks.findIndex((t) => t.id === qs.get('task')));
cur = seq.findIndex((k) => k.task === first);
startTask(first);
tasks[first].mix = 1;
mixStep(0);
setPose(REST, 0);
if (freeze && POSES[freeze]) setPose(POSES[freeze], 0);
else if (reduce) setPose(qOf(tasks[first].keys[0].pose), 1);
elapsed = reduce ? 0 : -2.3; // hold the folded pose while the robot draws in
renderer.compile(scene, camera);

if (qs.has('debug')) window.__dbg = {
  THREE, camera, controls, world, jaw, tasks, seq, renderer, scene, GRASP,
  get cur() { return cur; }, get held() { return held; },
  advance(sec) {
    for (let i = 0; i < sec * 60; i++) { step(1 / 60); mixStep(1 / 60); settleStep(1 / 60); headStep(1 / 60, performance.now()); }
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
  if (!reduce && !freeze) { step(dt); mixStep(dt); settleStep(dt); headStep(dt, performance.now()); }
  controls.update();
  renderer.render(scene, camera);
});
el.classList.add('ready');

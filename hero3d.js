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
  fetch('assets/xlerobot-demo.json?v=10').then((r) => r.json()),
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

// table + cube live in the robot's own (ROS, z-up) frame so the solved poses line up
const world = robot.getObjectByName('world');
const tz = demo.table_z, cs = demo.cube;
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

const cube = new THREE.Mesh(
  new THREE.BoxGeometry(cs, cs, cs),
  new THREE.MeshBasicMaterial({ color: ACCENT, clippingPlanes: [draft] })
);
cube.castShadow = true;
world.add(cube);
const A = new THREE.Vector3(...demo.A), B = new THREE.Vector3(...demo.B);
cube.position.copy(A);

// grasp point between the jaws, in the fixed jaw's frame
const jaw = robot.getObjectByName('Fixed_Jaw_2');
const GRASP = new THREE.Vector3(...demo.grasp);
const v = new THREE.Vector3();
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
function graspInWorld() {
  robot.updateMatrixWorld(true);
  return world.worldToLocal(jaw.localToWorld(v.copy(GRASP)));
}
// block orientation matching the gripper, so its faces stay square to the fingers
function jawQuatInWorld() {
  world.getWorldQuaternion(qa).invert();
  return qa.multiply(jaw.getWorldQuaternion(qb));
}

// keyframes: pose, jaw (0 closed, 1 open), seconds to reach it, event on arrival
const P = demo.poses, R0 = demo.rest;
const C = demo.coffee, CQ = C.poses;
const JC = (C.jaw_cup - demo.jaw_closed) / (demo.jaw_open - demo.jaw_closed); // jaw opening that just fits the cup
const OPEN = demo.jaw_open, CLOSED = demo.jaw_closed;
const keys = [
  { q: R0, jaw: 0, t: 0.01 },
  { q: P.hoverA, jaw: 1, t: 2.6 },
  { q: P.graspA, jaw: 1, t: 1.0 },
  { q: P.graspA, jaw: 0, t: 0.45, ev: 'grab' },
  { q: P.liftA, jaw: 0, t: 0.8 },
  { q: P.hoverB, jaw: 0, t: 1.5 },
  { q: P.placeB, jaw: 0, t: 1.0 },
  { q: P.placeB, jaw: 1, t: 0.45, ev: 'drop' },
  { q: P.liftB, jaw: 1, t: 0.8 },
  { q: P.liftB, jaw: 1, t: 0.5 },
  { q: P.placeB, jaw: 1, t: 1.0 },
  { q: P.placeB, jaw: 0, t: 0.45, ev: 'grab' },
  { q: P.liftB, jaw: 0, t: 0.8 },
  { q: P.hoverA, jaw: 0, t: 1.5 },
  { q: P.graspA, jaw: 0, t: 1.0 },
  { q: P.graspA, jaw: 1, t: 0.45, ev: 'drop' },
  { q: P.liftA, jaw: 1, t: 0.8 },
  { q: R0, jaw: 0, t: 1.4, ev: 'toCoffee' },
  ...coffeeKeys(),
  { q: R0, jaw: 0, t: 1.4, ev: 'toBlock', loop: 0 }, // back to the top: rest -> hover over the block
];
// ---------- scene 2: pour a cup of coffee into a mug ----------
function coffeeKeys() {
  return [
    { q: CQ.pregrasp, jaw: 1, t: 3.0 }, // the long unfold from rest: slow, one motion
    { q: CQ.grasp, jaw: 1, t: 1.0 },
    { q: CQ.grasp, jaw: JC, t: 0.45, ev: 'grabCup' },
    { q: CQ.lift, jaw: JC, t: 0.9 },
    { q: CQ.carry, jaw: JC, t: 1.4 },
    { q: CQ.pour, jaw: JC, t: 1.3 },
    { q: CQ.pour, jaw: JC, t: 1.6 },
    { q: CQ.carry, jaw: JC, t: 1.1 },
    { q: CQ.lift, jaw: JC, t: 1.4 },
    { q: CQ.grasp, jaw: JC, t: 0.9 },
    { q: CQ.grasp, jaw: 1, t: 0.45, ev: 'dropCup' },
    { q: CQ.pregrasp, jaw: 1, t: 0.8 },
  ];
}
const cupGroup = new THREE.Group(), coffeeScene = new THREE.Group();
world.add(coffeeScene);
const liquidMat = new THREE.MeshBasicMaterial({ color: ACCENT, clippingPlanes: [draft] });
function vessel(r, h, handle) {
  const g = new THREE.Group();
  const wall = new THREE.CylinderGeometry(r, r * 0.92, h, 40, 1, true).rotateX(Math.PI / 2).translate(0, 0, h / 2);
  const base = new THREE.CircleGeometry(r * 0.92, 40);
  for (const geo of [wall, base]) { const m = new THREE.Mesh(geo); blueprint(m); g.add(m); }
  if (handle) {
    const t = new THREE.Mesh(new THREE.TorusGeometry(h * 0.28, r * 0.14, 8, 24, Math.PI).rotateZ(-Math.PI / 2).rotateX(Math.PI / 2));
    t.position.set(0, r, h * 0.5); blueprint(t); g.add(t);
  }
  return g;
}
// liquid: a cylinder whose origin is its base, scaled in z for the fill level
function liquid(r, h) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 32).rotateX(Math.PI / 2).translate(0, 0, h / 2), liquidMat);
  return m;
}
const cupBody = vessel(C.cup_d / 2, C.cup_h, false);
// the cup is the thing being handled: draw it in the highlight colour, like the block
const cupEdge = new THREE.LineBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.95, clippingPlanes: [draft] });
const cupFill = new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide, clippingPlanes: [draft] });
cupBody.traverse((o) => { if (o.isLineSegments) o.material = cupEdge; else if (o.isMesh) o.material = cupFill; });
// coffee in the cup: the whole inside, cut off by a level plane so its surface stays flat as the cup tips
const level = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
const cupLiquidMat = new THREE.MeshBasicMaterial({ color: ACCENT, side: THREE.DoubleSide, clippingPlanes: [draft, level] });
const CUP_IN = C.cup_h - 0.003, FILL = 0.7; // full cup is 70% of the inside height
const cupCoffee = new THREE.Mesh(new THREE.CylinderGeometry(C.cup_d / 2 - 0.002, C.cup_d / 2 * 0.92 - 0.002, CUP_IN, 32).rotateX(Math.PI / 2).translate(0, 0, CUP_IN / 2 + 0.002), cupLiquidMat);
cupGroup.add(cupBody, cupCoffee);
coffeeScene.add(cupGroup);
const mug = vessel(C.mug_d / 2, C.mug_h, true);
const mugFill = new THREE.MeshBasicMaterial({ color: 0xa9cdf2, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide, clippingPlanes: [draft] });
mug.traverse((o) => { if (o.isMesh) o.material = mugFill; });
const mugCoffee = liquid(C.mug_d / 2 - 0.002, C.mug_h * 0.72);
mug.add(mugCoffee);
mug.position.set(C.mug[0], C.mug[1], tz);
coffeeScene.add(mug);
const CUP_HOME = new THREE.Vector3(C.cup[0], C.cup[1], tz);
let remaining = 1; // fraction of the cup still full
function homeCup() {
  coffeeScene.add(cupGroup);
  cupGroup.position.copy(CUP_HOME); cupGroup.quaternion.identity(); cupGroup.scale.setScalar(1);
}
function resetCoffee() {
  homeCup();
  remaining = 1; cupCoffee.visible = true;
  mugCoffee.scale.z = 0.001; mugCoffee.visible = false;
  drops.forEach((d) => (d.life = 0));
}
// the stream: a pool of droplets under gravity, in the robot's z-up frame
const DROPS = 220;
const dropMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.0026, 6, 4), liquidMat, DROPS);
dropMesh.frustumCulled = false;
coffeeScene.add(dropMesh);
const drops = Array.from({ length: DROPS }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0 }));
const M4 = new THREE.Matrix4(), ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const up = new THREE.Vector3(), base = new THREE.Vector3(), lvl = new THREE.Vector3(), lip = new THREE.Vector3(), side = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1);
let spawnAcc = 0;
function pourStep(dt) {
  if (!coffeeScene.visible) return;
  // cup's axis and lowest point of its rim, in world (robot) frame
  cupGroup.updateMatrixWorld(true);
  up.set(0, 0, 1).applyQuaternion(cupGroup.getWorldQuaternion(qa)).applyQuaternion(world.getWorldQuaternion(qb).invert());
  // the lowest point of the rim, where coffee leaves
  world.worldToLocal(cupGroup.localToWorld(lip.set(0, 0, C.cup_h)));
  side.copy(Z).addScaledVector(up, -up.z).negate();
  if (side.lengthSq() > 1e-6) lip.addScaledVector(side.normalize(), C.cup_d / 2);
  // coffee level: a flat plane through the axis at the filled height (volume-preserving while upright-ish);
  // once the cup is past ~78 degrees, whatever is left sits at the lip and runs out
  world.worldToLocal(cupGroup.localToWorld(base.set(0, 0, 0.002)));
  const zRaw = base.z + FILL * CUP_IN * remaining * up.z;
  const steep = up.z < 0.2;
  const zL = steep ? lip.z : Math.min(zRaw, lip.z);
  const held = cupGroup.parent === jaw;
  const rate = held && remaining > 0 ? (steep ? 1 : THREE.MathUtils.clamp((zRaw - lip.z) / 0.008, 0, 1)) : 0;
  if (rate > 0) {
    remaining = Math.max(0, remaining - rate * dt * 0.55);
    if (remaining < 0.04) remaining = 0;
    spawnAcc += rate * dt * 260;
    while (spawnAcc >= 1) {
      spawnAcc -= 1;
      const d = drops.find((x) => x.life <= 0);
      if (!d) break;
      d.p.copy(lip).add(new THREE.Vector3((Math.random() - 0.5) * 0.004, (Math.random() - 0.5) * 0.004, 0));
      d.v.set(up.x, up.y, 0).normalize().multiplyScalar(0.04 + Math.random() * 0.03); d.v.z = 0.01;
      d.life = 1;
    }
  }
  // level plane in three.js world space (robot z is world y)
  level.constant = world.localToWorld(lvl.set(base.x, base.y, zL)).y;
  cupCoffee.visible = remaining > 0;
  const fill = 1 - remaining;
  mugCoffee.visible = fill > 0.02;
  mugCoffee.scale.z = Math.max(0.001, fill);
  const surface = tz + 0.004 + C.mug_h * 0.72 * fill;
  drops.forEach((d, i) => {
    if (d.life > 0) {
      d.v.z -= 2.2 * dt;
      d.p.addScaledVector(d.v, dt);
      const inMug = Math.hypot(d.p.x - C.mug[0], d.p.y - C.mug[1]) < C.mug_d / 2;
      if ((inMug && d.p.z < surface) || d.p.z < tz) d.life = 0;
      dropMesh.setMatrixAt(i, d.life > 0 ? M4.makeTranslation(d.p.x, d.p.y, d.p.z) : ZERO);
    } else dropMesh.setMatrixAt(i, ZERO);
  });
  dropMesh.instanceMatrix.needsUpdate = true;
}

// scene swap: the outgoing props shrink away, the incoming ones draw in
let mix = 0, mixTarget = 0;
const sheet = [...document.querySelectorAll('.titleblock dt')].find((d) => d.textContent.trim() === 'Sheet')?.nextElementSibling;
function setScene(coffee) {
  mixTarget = coffee ? 1 : 0;
  if (coffee) resetCoffee();
  if (sheet) sheet.textContent = coffee ? '2 / 2' : '1 / 2';
  el.setAttribute('aria-label', coffee
    ? '3D model of the XLeRobot pouring a cup of coffee into a mug. Drag to look around.'
    : '3D model of the XLeRobot picking up a block and moving it across a table. Drag to look around.');
}
function mixStep(dt) {
  mix += THREE.MathUtils.clamp(mixTarget - mix, -dt * 1.8, dt * 1.8);
  const e = ease(mix);
  cube.scale.setScalar(Math.max(0.001, 1 - e));
  coffeeScene.scale.setScalar(Math.max(0.001, e));
  coffeeScene.position.set(C.mug[0] * (1 - e), C.mug[1] * (1 - e), tz * (1 - e)); // grow from the mug's spot
  cube.visible = e < 0.999; coffeeScene.visible = e > 0.001;
}

const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
let k = 1, elapsed = 0, held = false;

const VARS5 = [...demo.vars, 'Wrist_Roll_R'];
const q5 = (q) => (q.length === 5 ? q : [...q, 0]);
function pose(q, j) {
  q5(q).forEach((x, i) => setJoint(VARS5[i], x));
  setJoint('Jaw_R', CLOSED + (OPEN - CLOSED) * j);
}

function step(dt) {
  const a = keys[k - 1], b = keys[k];
  elapsed += dt;
  const u = ease(THREE.MathUtils.clamp(elapsed / b.t, 0, 1));
  const qa5 = q5(a.q), qb5 = q5(b.q); // pad 4-joint poses with wrist roll 0, so roll interpolates too
  pose(qa5.map((x, i) => x + (qb5[i] - x) * u), a.jaw + (b.jaw - a.jaw) * u);
  if (held) { cube.position.copy(graspInWorld()); cube.quaternion.copy(jawQuatInWorld()); }
  if (elapsed >= b.t) {
    if (b.ev === 'grab') held = true;
    if (b.ev === 'drop') { held = false; cube.position.z = tz + cs / 2; }
    if (b.ev === 'grabCup') jaw.attach(cupGroup);
    if (b.ev === 'dropCup') homeCup();
    if (b.ev === 'toCoffee') setScene(true);
    if (b.ev === 'toBlock') setScene(false);
    elapsed = 0;
    k = b.loop !== undefined ? b.loop + 1 : k + 1;
  }
}

pose(P.graspA, 0);
cube.quaternion.copy(jawQuatInWorld());
const qs = new URLSearchParams(location.search);
const freeze = qs.get('pose');
resetCoffee(); setScene(false); mixStep(1);
// open on the coffee pour (?scene=block starts on the block instead)
if (!reduce && (qs.get('scene') === 'coffee' || (qs.get('scene') !== 'block' && !freeze))) { k = keys.findIndex((x) => x.ev === 'toCoffee') + 1; setScene(true); mix = 1; mixStep(0); }
if (freeze && (P[freeze] || CQ[freeze])) { setScene(!!CQ[freeze]); mix = CQ[freeze] ? 1 : 0; mixStep(0); pose(P[freeze] || CQ[freeze], CQ[freeze] ? JC : 0); }
else if (reduce) pose(P.hoverA, 1);
else pose(R0, 0);

// hold the folded pose while the robot draws in (about 2 s), then start moving
elapsed = reduce ? 0 : -2.3;
coffeeScene.visible = true; cube.visible = true; renderer.compile(scene, camera); mixStep(0);

if (qs.has('debug')) window.__dbg = { THREE, camera, controls, world, jaw, cupGroup, mug, coffeeScene, graspInWorld, keys, get k() { return k; }, set k(v) { k = v; elapsed = 0; }, pose, CQ, JC,
  advance(sec) { for (let i = 0; i < sec * 60; i++) { step(1 / 60); mixStep(1 / 60); pourStep(1 / 60); } controls.update(); renderer.render(scene, camera); },
  get remaining() { return remaining; }, renderer, scene, cube, drops, mugCoffee, cupCoffee, get mix() { return mix; } };
let visible = true;
new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(el);
const clock = new THREE.Clock();
const t0 = performance.now();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (!visible) return;
  if (draft.constant < 9) { const s = (performance.now() - t0) / 1000; draft.constant = s > 2 ? 9 : s * 0.8; }
  if (!reduce && !freeze) { step(dt); mixStep(dt); pourStep(dt); }
  controls.update();
  renderer.render(scene, camera);
});
el.classList.add('ready');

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
  fetch('assets/xlerobot-demo.json?v=8').then((r) => r.json()),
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
const OPEN = demo.jaw_open, CLOSED = demo.jaw_closed;
const keys = [
  { q: R0, jaw: 0, t: 0.01 },
  { q: P.hoverA, jaw: 1, t: 1.8 },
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
  { q: P.liftA, jaw: 1, t: 0.5, loop: 1 },
];
const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
let k = 1, elapsed = 0, held = false;

function pose(q, j) {
  demo.vars.forEach((n, i) => setJoint(n, q[i]));
  setJoint('Jaw_R', CLOSED + (OPEN - CLOSED) * j);
}

function step(dt) {
  const a = keys[k - 1], b = keys[k];
  elapsed += dt;
  const u = ease(Math.min(1, elapsed / b.t));
  pose(a.q.map((x, i) => x + (b.q[i] - x) * u), a.jaw + (b.jaw - a.jaw) * u);
  if (held) { cube.position.copy(graspInWorld()); cube.quaternion.copy(jawQuatInWorld()); }
  if (elapsed >= b.t) {
    if (b.ev === 'grab') held = true;
    if (b.ev === 'drop') { held = false; cube.position.z = tz + cs / 2; }
    elapsed = 0;
    k = b.loop ? b.loop + 1 : k + 1;
  }
}

pose(P.graspA, 0);
cube.quaternion.copy(jawQuatInWorld());
const freeze = new URLSearchParams(location.search).get('pose');
if (freeze && P[freeze]) pose(P[freeze], 0);
else if (reduce) pose(P.hoverA, 1);
else pose(R0, 0);

let visible = true;
new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(el);
const clock = new THREE.Clock();
const t0 = performance.now();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (!visible) return;
  if (draft.constant < 9) { const s = (performance.now() - t0) / 1000; draft.constant = s > 2 ? 9 : s * 0.8; }
  if (!reduce && !freeze) step(dt);
  controls.update();
  renderer.render(scene, camera);
});
el.classList.add('ready');

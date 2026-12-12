// Shared by the hero demos (hero3d.js) and the playground (playground.js): the robot model and its
// task data, the blueprint look, the room, the occupancy map and the depth-camera scan.
// Frames: the robot repo's ROS frame (z up) lives under the model's `world` node; ROS (x, y, z) is
// three.js (x, z, -y).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export { THREE };
export const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const ACCENT = 0xffcf5c;

// drafting reveal: every drawing builds up from the floor in the first two seconds
export const draft = new THREE.Plane(new THREE.Vector3(0, -1, 0), reduce ? 9 : 0);
const t0 = performance.now();
export function draftTick() {
  if (draft.constant < 9) { const s = (performance.now() - t0) / 1000; draft.constant = s > 2 ? 9 : s * 0.8; }
}

const [gltf, demo] = await Promise.all([
  new GLTFLoader().loadAsync('assets/xlerobot-rig.glb?v=8'),
  fetch('assets/xlerobot-demo.json?v=15').then((r) => r.json()),
]);
export { demo };

// ---------- the look: translucent blue solids with white drafted edges ----------
export const fillMat = new THREE.MeshBasicMaterial({ color: 0x2a6fb5, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide, clippingPlanes: [draft] });
export const edgeMat = new THREE.LineBasicMaterial({ color: 0xf3f8ff, transparent: true, opacity: 0.85, clippingPlanes: [draft] });
export function blueprint(o) {
  o.material = fillMat;
  o.add(new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 28), edgeMat));
}
gltf.scene.traverse((o) => { if (o.isMesh) blueprint(o); });   // once; copies share these geometries
export const blockMat = new THREE.MeshBasicMaterial({ color: ACCENT, clippingPlanes: [draft] });
export const blockEdge = new THREE.LineBasicMaterial({ color: 0x0f3561, clippingPlanes: [draft] });
export const gridMat = new THREE.LineBasicMaterial({ color: 0xf3f8ff, transparent: true, opacity: 0.18 });

// ---------- task data ----------
export const Z = new THREE.Vector3(0, 0, 1);
export const clamp = THREE.MathUtils.clamp;
export const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const POSES = demo.poses, REST = demo.rest, VARS = demo.vars, PATHS = demo.paths;
export const ROOM = demo.room, TB = demo.table, BASE = demo.base;
export const OPEN = demo.jaw_open, CLOSED = demo.jaw_closed;
export const qOf = (name) => (name === 'rest' ? REST : POSES[name]);
export const lerpArr = (a, b, f) => a.map((x, i) => x + (b[i] - x) * f);
export function along(path, u) {   // piecewise-linear through a list of vectors (same as the checker)
  const m = path.length - 1, s = Math.min(u * m, m - 1e-9), i = Math.floor(s);
  return lerpArr(path[i], path[i + 1], s - i);
}

// ---------- the room on a 2.5 cm grid ----------
export const FOV = THREE.MathUtils.degToRad(87), RANGE = 2.6, RAYS = 48;   // depth camera: 87 deg wide, mapped to 2.6 m
export const RES = 0.025;
export const [mx0, mx1, my0, my1] = ROOM.bounds;
export const MW = Math.round((mx1 - mx0) / RES), MH = Math.round((my1 - my0) / RES);
export const cellOf = (x, y) => [Math.floor((x - mx0) / RES), Math.floor((my1 - y) / RES)];   // [col, row]
export const cellXY = (c, r) => [mx0 + (c + 0.5) * RES, my1 - (r + 0.5) * RES];
// every obstacle as a plan-view rectangle with a height band (tables: four legs and a top)
export const obstacles = [];
for (const b of ROOM.boxes) obstacles.push({ x0: b.c[0] - b.s[0] / 2, x1: b.c[0] + b.s[0] / 2, y0: b.c[1] - b.s[1] / 2, y1: b.c[1] + b.s[1] / 2, z0: 0, z1: b.h, name: b.name });
for (const t of ROOM.tables) {
  const hw = TB.w / 2, hd = TB.d / 2, [cx, cy] = t.c, L = TB.leg / 2;
  obstacles.push({ x0: cx - hw, x1: cx + hw, y0: cy - hd, y1: cy + hd, z0: TB.z - TB.top, z1: TB.z, name: 'table', top: true });
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const lx = cx + sx * (hw - 0.015), ly = cy + sy * (hd - 0.015);
    obstacles.push({ x0: lx - L, x1: lx + L, y0: ly - L, y1: ly + L, z0: 0, z1: TB.z, name: 'leg' });
  }
}
// what the depth camera sees as solid: boxes and whole tables
export const occ = new Uint8Array(MW * MH);
{
  const fill = (x0, x1, y0, y1) => {
    for (let r = 0; r < MH; r++) for (let c = 0; c < MW; c++) {
      const [x, y] = cellXY(c, r);
      if (x > x0 && x < x1 && y > y0 && y < y1) occ[r * MW + c] = 1;
    }
  };
  for (const o of obstacles) if (o.name !== 'leg') fill(o.x0, o.x1, o.y0, o.y1);
}

// ---------- a robot copy: joints, base, named frames ----------
export function makeRobot() {
  const robot = gltf.scene.clone(true);
  const J = {};
  for (const [name, j] of Object.entries(demo.joints)) {
    const node = robot.getObjectByName(j.node);
    if (node) J[name] = { node, axis: new THREE.Vector3(...j.axis), base: node.quaternion.clone() };
  }
  const tmpQ = new THREE.Quaternion();
  const setJoint = (name, q) => { const j = J[name]; if (j) j.node.quaternion.copy(j.base).multiply(tmpQ.setFromAxisAngle(j.axis, q)); };
  for (const [k, v] of Object.entries({ Rotation_L: 1.57, Pitch_L: 3.3, Elbow_L: 3.0, Wrist_Pitch_L: 0.8 })) setJoint(k, v);
  const setPose = (q, j) => { q.forEach((x, i) => setJoint(VARS[i], x)); setJoint('Jaw_R', CLOSED + (OPEN - CLOSED) * j); };

  // base: drive the floating joint; the wheels turn with the distance travelled
  const baseNode = robot.getObjectByName('J_joint_0');
  const base0 = { p: baseNode.position.clone(), q: baseNode.quaternion.clone() };
  const bpose = [0, 0, 0], wheel = { l: 0, r: 0 }, yawQ = new THREE.Quaternion();
  function setBase(x, y, a) {
    const ca = Math.cos(bpose[2]), sa = Math.sin(bpose[2]);
    const fwd = (x + Math.cos(a) * BASE.axle - bpose[0] - ca * BASE.axle) * ca + (y + Math.sin(a) * BASE.axle - bpose[1] - sa * BASE.axle) * sa;
    const da = wrap(a - bpose[2]);
    wheel.l += (fwd - BASE.wheel_y * da) / BASE.wheel_r;
    wheel.r += (fwd + BASE.wheel_y * da) / BASE.wheel_r;
    bpose[0] = x; bpose[1] = y; bpose[2] = a;
    baseNode.position.set(base0.p.x + x, base0.p.y + y, base0.p.z);
    baseNode.quaternion.copy(yawQ.setFromAxisAngle(Z, a)).multiply(base0.q);
    setJoint('left_wheel_joint', wheel.l);
    setJoint('right_wheel_joint', wheel.r);
  }
  return {
    robot, J, setJoint, setPose, setBase, bpose, base0,
    world: robot.getObjectByName('world'),
    jaw: robot.getObjectByName('Fixed_Jaw_2'),
    chassis: robot.getObjectByName('chassis'),
    headCam: robot.getObjectByName('head_camera_link'),
    GRASP: new THREE.Vector3(...demo.grasp),
  };
}

// ---------- room furniture ----------
function box(sx, sy, sz, x, y, z, parent) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz));
  m.position.set(x, y, z);
  blueprint(m);
  parent.add(m);
  return m;
}
export function makeTable(world, t) {
  const g = new THREE.Group();
  g.position.set(t.c[0], t.c[1], 0);
  g.rotation.z = t.yaw;
  const hw = TB.w / 2, hd = TB.d / 2, tz = TB.z;
  box(TB.w, TB.d, TB.top, 0, 0, tz - TB.top / 2, g);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) box(TB.leg, TB.leg, tz - TB.top, sx * (hw - 0.015), sy * (hd - 0.015), (tz - TB.top) / 2, g);
  world.add(g);
  return g;
}
export function buildRoom(world) {
  ROOM.tables.forEach((t) => makeTable(world, t));
  const t = 0.06, wh = ROOM.wall_h;
  box(t, my1 - my0 + 2 * t, wh, mx0 - t / 2, (my0 + my1) / 2, wh / 2, world);
  box(t, my1 - my0 + 2 * t, wh, mx1 + t / 2, (my0 + my1) / 2, wh / 2, world);
  box(mx1 - mx0, t, wh, (mx0 + mx1) / 2, my0 - t / 2, wh / 2, world);
  box(mx1 - mx0, t, wh, (mx0 + mx1) / 2, my1 + t / 2, wh / 2, world);
  for (const b of ROOM.boxes) box(b.s[0], b.s[1], b.h, b.c[0], b.c[1], b.h / 2, world);
}

export function makeBlock(size) {
  const geo = new THREE.BoxGeometry(size, size, size);
  const mesh = new THREE.Mesh(geo, blockMat);
  mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), blockEdge));
  return mesh;
}

// ---------- occupancy map: a texture on the floor, built ray by ray ----------
export function makeMap(world) {
  const canvas = document.createElement('canvas');
  canvas.width = MW; canvas.height = MH;
  const ctx = canvas.getContext('2d'), img = ctx.createImageData(MW, MH);
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter; tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, clippingPlanes: [draft] });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(mx1 - mx0, my1 - my0), mat);
  plane.position.set((mx0 + mx1) / 2, (my0 + my1) / 2, 0.004);
  world.add(plane);
  const seen = new Uint8Array(MW * MH), FREE = [110, 175, 255, 90], WALL = [243, 248, 255, 235];
  const total = occ.reduce((n, v) => n + (v ? 0 : 1), 0);
  return {
    canvas, mat, plane, seen, free: 0, total, dirty: false, version: 0,
    mark(i, v) {
      if (seen[i] === v || seen[i] === 2) return;
      if (!seen[i]) this.free++;
      seen[i] = v; img.data.set(v === 2 ? WALL : FREE, i * 4); this.dirty = true;
    },
    clear() { seen.fill(0); img.data.fill(0); this.free = 0; this.dirty = true; this.flush(); },
    flush() { if (this.dirty) { ctx.putImageData(img, 0, 0); tex.needsUpdate = true; this.dirty = false; this.version++; } },
    complete() {   // a finished map: every free cell, obstacle outlines and the walls
      for (let r = 0; r < MH; r++) for (let c = 0; c < MW; c++) {
        const i = r * MW + c, edge = !r || !c || r === MH - 1 || c === MW - 1;
        if (!occ[i]) this.mark(i, edge ? 2 : 1);
        else if ([i - 1, i + 1, i - MW, i + MW].some((n) => n >= 0 && n < MW * MH && !occ[n])) this.mark(i, 2);
      }
      this.flush();
    },
  };
}

// one depth-camera frame: RAYS rays across the field of view, from the head camera, onto the map
const cp = new THREE.Vector3(), cf = new THREE.Vector3(), inv = new THREE.Matrix4();
export function scan(map, headCam, world) {
  world.worldToLocal(headCam.getWorldPosition(cp));
  cf.setFromMatrixColumn(headCam.matrixWorld, 0).transformDirection(inv.copy(world.matrixWorld).invert());
  const yaw = Math.atan2(cf.y, cf.x);
  for (let k = 0; k < RAYS; k++) {
    const a = yaw + FOV * (k / (RAYS - 1) - 0.5), dx = Math.cos(a), dy = Math.sin(a);
    let prev = -1;
    for (let s = 0.25; s < RANGE; s += RES * 0.7) {
      const c = Math.floor((cp.x + dx * s - mx0) / RES), r = Math.floor((my1 - (cp.y + dy * s)) / RES);
      if (c < 0 || r < 0 || c >= MW || r >= MH) { if (prev >= 0) map.mark(prev, 2); break; }   // the wall
      const i = r * MW + c;
      if (occ[i]) { map.mark(i, 2); break; }
      if (i !== prev) map.mark(i, 1);
      prev = i;
    }
  }
  map.flush();
}

// the depth camera's view: a faint pyramid from the head
export function makeCone(headCam, L = 0.9) {
  const w = L * Math.tan(FOV / 2), v = L * Math.tan(THREE.MathUtils.degToRad(29));
  const P = [[0, 0, 0], [L, w, v], [L, -w, v], [L, -w, -v], [L, w, -v]].map((p) => new THREE.Vector3(...p));
  const cone = new THREE.Group();
  cone.add(new THREE.Mesh(new THREE.BufferGeometry().setFromPoints([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1].map((i) => P[i])),
    new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false, clippingPlanes: [draft] })));
  cone.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints([0, 1, 0, 2, 0, 3, 0, 4, 1, 2, 2, 3, 3, 4, 4, 1].map((i) => P[i])),
    new THREE.LineBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.6, clippingPlanes: [draft] })));
  headCam.add(cone);
  return cone;
}

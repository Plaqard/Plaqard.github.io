// Sheet 04, the playground: the same robot and room as the hero, driven by the visitor.
//   Drive: WASD / arrow keys, or the on-screen stick on touch screens. Collisions use points sampled
//          from the robot's own meshes against the room's obstacles (tables are legs plus a top).
//   Go:    click the floor (or the minimap). A* on a 2.5 cm grid, then pure pursuit on the axle.
//   Map:   the head's depth camera fills the occupancy map as you drive; auto-explore chases frontiers.
//   Arm:   joint sliders, or "reach" mode: the gripper follows the cursor by damped least-squares IK.
//   Fetch: pick the block from the near table and set it on the far one, with the planned poses
//          from tools/plan_tasks.py (the same ones the checker verifies), or by hand in reach mode.
import {
  THREE, reduce, ACCENT, draft, draftTick, demo, gridMat, clamp, ease, wrap, REST, VARS, BASE, OPEN, CLOSED, qOf, along,
  TB, ROOM, RES, mx0, mx1, my0, my1, MW, MH, cellOf, cellXY, obstacles, occ, makeRobot, buildRoom, makeBlock, makeMap, scan, makeCone,
} from './sim.js?v=1';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const root = document.getElementById('play');
const view = document.getElementById('play-view');
const $ = (s) => root.querySelector(s);
const $$ = (s) => [...root.querySelectorAll(s)];
const qs = new URLSearchParams(location.search);
const coarse = matchMedia('(pointer: coarse)').matches;
if (coarse) root.querySelector('.engage-cue span').textContent = 'Tap to take control';

// ---------- scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.localClippingEnabled = true;
view.prepend(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 60);
const controls = new OrbitControls(camera, view);
Object.assign(controls, { enablePan: false, enableZoom: false, enableDamping: true, minPolarAngle: 0.2, maxPolarAngle: 1.45, minDistance: 1.3, maxDistance: 9, zoomSpeed: 0.7 });
const grid = new THREE.GridHelper(4.8, 48);
grid.material = gridMat;
scene.add(grid);

const R = makeRobot();
const { robot, setJoint, setPose, setBase, base0, world, jaw, chassis, headCam, GRASP } = R;
scene.add(robot);
const AX = BASE.axle, C0x = base0.p.x, C0y = base0.p.y;   // the base turns about its own origin

const fetchTask = demo.tasks.find((t) => t.id === 'fetch');
const BLOCK = fetchTask.props[0];
const armKeys = fetchTask.keys.filter((k) => !k.drive);
const gi = armKeys.findIndex((k) => k.grab);
const PICK = armKeys.slice(0, gi + 2);    // reach, descend, grab, lift
const PLACE = armKeys.slice(gi + 2);      // over the far table, descend, drop, lift, fold
const CARRY = qOf(PICK[PICK.length - 1].pose);
const DOCK = demo.docks;
const LIM = VARS.map((n) => demo.limits[n]);
const JAW_LIM = demo.limits.Jaw_R;
const TIP = new THREE.Vector3(0, -1, 0);   // the fingers point along the jaw's -y

// ---------- collision model: points sampled from the robot's meshes, in the base frame ----------
const tmpV = new THREE.Vector3();
function samplePoints(q, extra) {
  setPose(q, 0); setBase(0, 0, 0); robot.updateMatrixWorld(true);
  const seen = new Set(), out = [];
  const add = (x, y, z) => {
    const k = Math.round(x / 0.03) + ',' + Math.round(y / 0.03) + ',' + Math.round(z / 0.03);
    if (!seen.has(k)) { seen.add(k); out.push(x - C0x, y - C0y, z); }
  };
  robot.traverse((o) => {
    if (!o.isMesh) return;
    const pos = o.geometry.attributes.position, stepN = Math.max(1, Math.floor(pos.count / 5000));
    for (let i = 0; i < pos.count; i += stepN) {
      tmpV.fromBufferAttribute(pos, i); o.localToWorld(tmpV); world.worldToLocal(tmpV);
      add(tmpV.x, tmpV.y, tmpV.z);
    }
  });
  if (extra) {   // the carried block: a 3 cm cube at the grasp point
    jaw.localToWorld(tmpV.copy(GRASP)); world.worldToLocal(tmpV);
    const h = BLOCK.size / 2;
    for (const dx of [-h, 0, h]) for (const dy of [-h, 0, h]) for (const dz of [-h, h]) add(tmpV.x + dx, tmpV.y + dy, tmpV.z + dz);
  }
  return new Float32Array(out);
}
const PTS_REST = samplePoints(REST);
const PTS_CARRY = samplePoints(CARRY, true);
const PTS_LOW = PTS_REST.filter((_, i, a) => a[i - (i % 3) + 2] < 0.62);   // base and torso only (arm under manual control)
// radii about the axle, for the planner
let R_IN = 0, R_OUT = 0;
for (let i = 0; i < PTS_REST.length; i += 3) {
  const px = PTS_REST[i] + C0x - AX, py = PTS_REST[i + 1] + C0y;
  R_IN = Math.max(R_IN, Math.abs(py));
  R_OUT = Math.max(R_OUT, Math.hypot(px, py));
}

const M = 0.01;
function hits(x, y, a, P) {
  const ca = Math.cos(a), sa = Math.sin(a), ox = C0x + x, oy = C0y + y;
  let n = 0;
  for (let i = 0; i < P.length; i += 3) {
    const px = P[i], py = P[i + 1], z = P[i + 2];
    const wx = ca * px - sa * py + ox, wy = sa * px + ca * py + oy;
    if (z < ROOM.wall_h && (wx < mx0 + M || wx > mx1 - M || wy < my0 + M || wy > my1 - M)) { n++; continue; }
    for (const o of obstacles) {
      if (z > o.z0 && z < o.z1 + 0.01 && wx > o.x0 - M && wx < o.x1 + M && wy > o.y0 - M && wy < o.y1 + M) { n++; break; }
    }
  }
  return n;
}

// ---------- the room ----------
buildRoom(world);
const map = makeMap(world);
const cone = makeCone(headCam, 0.7);
const block = makeBlock(BLOCK.size);
world.add(block);

const routeMat = new THREE.LineDashedMaterial({ color: ACCENT, dashSize: 0.05, gapSize: 0.035, transparent: true, opacity: 0.95, clippingPlanes: [draft] });
const route = new THREE.Line(new THREE.BufferGeometry(), routeMat);
route.visible = false;
world.add(route);
function ring(r, color, opacity) {
  const pts = [];
  for (let i = 0; i <= 48; i++) pts.push(new THREE.Vector3(Math.cos((i / 48) * Math.PI * 2) * r, Math.sin((i / 48) * Math.PI * 2) * r, 0));
  return new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
}
const goalMark = new THREE.Group();
goalMark.add(ring(0.09, ACCENT, 0.95), ring(0.045, ACCENT, 0.7));
goalMark.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0.35)]), new THREE.LineBasicMaterial({ color: ACCENT })));
goalMark.visible = false;
world.add(goalMark);
const hoverMark = ring(0.07, 0xf3f8ff, 0.6);
hoverMark.visible = false;
world.add(hoverMark);
const reachMark = new THREE.Group();
reachMark.add(ring(0.025, ACCENT, 1), ring(0.04, ACCENT, 0.5));
const reachDrop = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]),
  new THREE.LineDashedMaterial({ color: ACCENT, dashSize: 0.02, gapSize: 0.015, transparent: true, opacity: 0.6 }));
reachDrop.computeLineDistances();
reachMark.add(reachDrop);
reachMark.visible = false;
world.add(reachMark);

// ---------- state ----------
const START = [0.75, 0.35, 0];
const S = { x: START[0], y: START[1], a: START[2], v: 0, w: 0 };
const arm = { q: REST.slice(), qT: REST.slice(), jaw: 0, jawT: 0, mode: 'idle', seq: null, ik: null, roll: REST[4] };
let held = null;          // 'auto' (planned grasp) or 'hand' (reach / sliders)
let auto = null;          // the autopilot's current job
let exploring = false;
const keys = new Set(), released = new Set();   // a tap counts for at least one frame
const joy = { x: 0, y: 0, on: false };
let engaged = false, camMode = 'follow', camMoved = false;
const mission = { t: 0, running: false, done: false, usedAuto: false, byHand: false, best: +localStorage.getItem('xlr-best') || 0 };
const badges = new Set(JSON.parse(localStorage.getItem('xlr-badges') || '[]'));
let falling = null, settle = null;

const axleOf = (x, y, a) => [C0x + x + Math.cos(a) * AX, C0y + y + Math.sin(a) * AX];
const poseFromAxle = (ax, ay, a) => [ax - C0x - Math.cos(a) * AX, ay - C0y - Math.sin(a) * AX];
const heading = () => S.a + Math.PI;   // the robot drives toward its -x
function applyBase() { setBase(S.x, S.y, S.a); }

function resetBlock() {
  world.attach(block);
  block.position.set(...BLOCK.pos);
  block.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), BLOCK.yaw);
  block.scale.setScalar(1);
  held = null; falling = null; settle = null;
}
const blockHome = () => block.parent === world && block.position.distanceTo(tmpV.set(...BLOCK.pos)) < 0.004;

// ---------- planner: A* over a cost grid, then line-of-sight smoothing ----------
const dist = new Float32Array(MW * MH), cost = new Float32Array(MW * MH), blocked = new Uint8Array(MW * MH);
{
  const rects = obstacles.filter((o) => o.name !== 'leg');
  for (let r = 0; r < MH; r++) for (let c = 0; c < MW; c++) {
    const [x, y] = cellXY(c, r);
    let d = Math.min(x - mx0, mx1 - x, y - my0, my1 - y);
    for (const o of rects) {
      const dx = Math.max(o.x0 - x, 0, x - o.x1), dy = Math.max(o.y0 - y, 0, y - o.y1);
      d = Math.min(d, Math.hypot(dx, dy));
    }
    const i = r * MW + c;
    dist[i] = d;
    blocked[i] = d < R_IN + 0.025 ? 1 : 0;
    const k = clamp((R_OUT + 0.08 - d) / (R_OUT + 0.08 - R_IN), 0, 1);
    cost[i] = 1 + 7 * k * k;
  }
}
const inGrid = (c, r) => c >= 0 && r >= 0 && c < MW && r < MH;
function nearestFree(c, r, ok = (i) => !blocked[i], maxRad = 40) {
  c = clamp(c, 0, MW - 1); r = clamp(r, 0, MH - 1);
  if (ok(r * MW + c)) return [c, r];
  for (let rad = 1; rad < maxRad; rad++) {
    let best = null, bd = 1e9;
    for (let dr = -rad; dr <= rad; dr++) for (let dc = -rad; dc <= rad; dc++) {
      if (Math.max(Math.abs(dr), Math.abs(dc)) !== rad) continue;
      const cc = c + dc, rr = r + dr;
      if (inGrid(cc, rr) && ok(rr * MW + cc) && dr * dr + dc * dc < bd) { bd = dr * dr + dc * dc; best = [cc, rr]; }
    }
    if (best) return best;
  }
  return null;
}
// somewhere the robot can turn on the spot: clear of everything by its full radius about the axle
const turnable = (i) => dist[i] > R_OUT + 0.03;
// a small binary heap keyed on f
function Heap() {
  const ids = [], fs = [];
  return {
    get size() { return ids.length; },
    push(id, f) {
      ids.push(id); fs.push(f);
      let i = ids.length - 1;
      while (i > 0) { const p = (i - 1) >> 1; if (fs[p] <= fs[i]) break; [ids[p], ids[i]] = [ids[i], ids[p]]; [fs[p], fs[i]] = [fs[i], fs[p]]; i = p; }
    },
    pop() {
      const top = ids[0], li = ids.pop(), lf = fs.pop();
      if (ids.length) {
        ids[0] = li; fs[0] = lf;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1, r = l + 1;
          let m = i;
          if (l < ids.length && fs[l] < fs[m]) m = l;
          if (r < ids.length && fs[r] < fs[m]) m = r;
          if (m === i) break;
          [ids[m], ids[i]] = [ids[i], ids[m]]; [fs[m], fs[i]] = [fs[i], fs[m]]; i = m;
        }
      }
      return top;
    },
  };
}
const gScore = new Float32Array(MW * MH), came = new Int32Array(MW * MH);
const NB = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
function plan(sx, sy, gx, gy, exact) {
  const s = nearestFree(...cellOf(sx, sy)), g = (exact ? null : nearestFree(...cellOf(gx, gy), turnable, 44)) || nearestFree(...cellOf(gx, gy));
  if (!s || !g) return null;
  const si = s[1] * MW + s[0], gi2 = g[1] * MW + g[0];
  gScore.fill(Infinity); came.fill(-1);
  const open = Heap();
  gScore[si] = 0;
  const h = (c, r) => { const dx = Math.abs(c - g[0]), dy = Math.abs(r - g[1]); return dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy); };
  open.push(si, h(...s));
  while (open.size) {
    const i = open.pop();
    if (i === gi2) break;
    const c = i % MW, r = (i / MW) | 0;
    for (const [dc, dr, len] of NB) {
      const cc = c + dc, rr = r + dr;
      if (!inGrid(cc, rr)) continue;
      const j = rr * MW + cc;
      if (blocked[j]) continue;
      const t = gScore[i] + len * (cost[i] + cost[j]) / 2;
      if (t < gScore[j]) { gScore[j] = t; came[j] = i; open.push(j, t + h(cc, rr)); }
    }
  }
  if (gScore[gi2] === Infinity) return null;
  const cells = [];
  for (let i = gi2; i !== -1; i = came[i]) cells.push(i);
  cells.reverse();
  const pts = cells.map((i) => cellXY(i % MW, (i / MW) | 0));
  const raw = idxOf([gx, gy]);
  if (raw >= 0 && (exact ? !blocked[raw] : turnable(raw))) pts[pts.length - 1] = [gx, gy];   // the exact click, unless it was too close to something
  return smooth(pts);
}
function clear(a, b) {   // straight segment a-b stays on free, low-cost cells
  const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (RES * 0.5));
  const ca = cost[idxOf(a)], cb = cost[idxOf(b)], lim = Math.max(ca, cb, 1.5);
  for (let k = 0; k <= n; k++) {
    const i = idxOf([a[0] + (b[0] - a[0]) * (k / n), a[1] + (b[1] - a[1]) * (k / n)]);
    if (i < 0 || blocked[i] || cost[i] > lim + 1e-3) return false;
  }
  return true;
}
function idxOf(p) { const [c, r] = cellOf(p[0], p[1]); return inGrid(c, r) ? r * MW + c : -1; }
function smooth(pts) {
  const out = [pts[0]];
  let i = 0;
  while (i < pts.length - 1) {
    let j = pts.length - 1;
    while (j > i + 1 && !clear(pts[i], pts[j])) j--;
    out.push(pts[j]);
    i = j;
  }
  return out;
}

// ---------- autopilot jobs ----------
// go: follow a path with pure pursuit; turn: rotate to a yaw; roll: scripted straight move (docking);
// spin: a full turn on the spot (exploring)
function showRoute(path) {
  if (!path) { route.visible = false; goalMark.visible = false; return; }
  const pts = path.map(([x, y]) => new THREE.Vector3(x, y, 0.012));
  route.geometry.dispose();
  route.geometry = new THREE.BufferGeometry().setFromPoints(pts);
  route.computeLineDistances();
  route.visible = true;
  const [gx, gy] = path[path.length - 1];
  goalMark.position.set(gx, gy, 0.01);
  goalMark.visible = true;
}
function stopAuto(msg) {
  auto = null;
  showRoute(null);
  if (msg) toast(msg);
}
const preDock = (D) => [D[0] + Math.cos(D[2]) * 0.42, D[1] + Math.sin(D[2]) * 0.42, D[2]];   // 42 cm back from the table
const dockedAt = () => [DOCK.A, DOCK.B].find((D) => Math.hypot(S.x - D[0], S.y - D[1]) < 0.06 && Math.abs(wrap(S.a - D[2])) < 0.15);
function goTo(gx, gy, opts = {}) {
  if (busy()) { toast('Busy. The arm is working.'); return false; }
  const dk = dockedAt();
  if (dk && !opts.undocked) {   // parked at a table: back straight out first, the way it came in
    auto = { kind: 'roll', from: [S.x, S.y, S.a], to: preDock(dk), u: 0, T: 2.2, label: 'Backing out', then: () => { auto = null; goTo(gx, gy, { ...opts, undocked: true }); } };
    startTimer();
    return true;
  }
  const [ax, ay] = axleOf(S.x, S.y, S.a);
  const path = plan(ax, ay, gx, gy, opts.exact);
  if (!path) { toast("Can't find a way there"); return false; }
  path[0] = [ax, ay];
  const len = path.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - path[i - 1][0], p[1] - path[i - 1][1]) : 0), 0);
  if (len > 0.6 && !opts.quiet) mission.usedAuto = true;
  auto = { kind: 'go', path, i: 1, yaw: opts.yaw, then: opts.then, stuck: 0, label: opts.label || 'Driving to the goal', goal: [gx, gy], opts, tries: opts.tries || 0 };
  showRoute(path);
  startTimer();
  return true;
}
function dockAt(D, then, label) {
  const [ax, ay] = axleOf(...D), fx = -Math.cos(D[2]), fy = -Math.sin(D[2]);
  const pre = [ax - fx * 0.42, ay - fy * 0.42];
  const roll = () => { auto = { kind: 'roll', from: [S.x, S.y, S.a], to: D, u: 0, T: Math.max(0.6, Math.hypot(S.x - D[0], S.y - D[1]) / 0.16), then, label: 'Docking' }; };
  const [cx, cy] = axleOf(S.x, S.y, S.a);
  const off = Math.hypot(cx - pre[0], cy - pre[1]), dA = Math.abs(wrap(S.a - D[2]));
  if (Math.hypot(S.x - D[0], S.y - D[1]) < 0.02 && dA < 0.04) { then(); return; }
  // already close to the dock's approach line: straight in
  const along = (cx - ax) * -fx + (cy - ay) * -fy, side = Math.abs((cx - ax) * -fy - (cy - ay) * -fx);
  if (along > -0.02 && along < 0.5 && side < 0.05 && dA < 0.12) { roll(); return; }
  if (off < 0.06) { auto = { kind: 'turn', yaw: D[2], then: roll, label: 'Lining up' }; return; }
  goTo(pre[0], pre[1], { yaw: D[2], then: roll, label, exact: true });
}

// ---------- the arm: planned sequences, reach (IK) and sliders ----------
const busy = () => arm.mode === 'seq' || auto?.kind === 'roll';
function playArm(seqKeys, done) {
  arm.mode = 'seq';
  arm.seq = { keys: seqKeys, i: 0, t: 0, fromQ: arm.q.slice(), fromJaw: arm.jaw, done };
  reachMark.visible = false;
}
function armSeqStep(dt) {
  const s = arm.seq, k = s.keys[s.i];
  s.t += dt;
  const u = ease(clamp(s.t / k.t, 0, 1)), qb = qOf(k.pose);
  arm.q = along(k.via ? [s.fromQ, ...k.via.map(qOf), qb] : [s.fromQ, qb], u);
  arm.jaw = s.fromJaw + (k.jaw - s.fromJaw) * u;
  if (s.t < k.t) return;
  s.fromQ = qb.slice(); s.fromJaw = k.jaw; s.t = 0;
  if (k.grab) { setPose(arm.q, arm.jaw); robot.updateMatrixWorld(true); jaw.attach(block); held = 'auto'; }
  if (k.drop && held) { release(k.at); }
  if (++s.i >= s.keys.length) {
    arm.mode = 'idle'; arm.qT = arm.q.slice(); arm.jawT = arm.jaw; arm.seq = null;
    s.done?.();
  }
}
function release(at) {
  world.attach(block);
  held = null;
  const xa = new THREE.Vector3(1, 0, 0).applyQuaternion(block.quaternion);
  const q1 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.atan2(xa.y, xa.x));
  if (at) { settle = { p0: block.position.clone(), q0: block.quaternion.clone(), p1: new THREE.Vector3(...at), q1, u: 0 }; return; }
  // dropped by hand: fall onto whatever is below, then lie flat
  const { x, y } = block.position, h = BLOCK.size / 2;
  let zs = h;
  for (const t of ROOM.tables) if (Math.abs(x - t.c[0]) < TB.w / 2 && Math.abs(y - t.c[1]) < TB.d / 2 && block.position.z > TB.z) zs = TB.z + h;
  for (const b of ROOM.boxes) if (Math.abs(x - b.c[0]) < b.s[0] / 2 && Math.abs(y - b.c[1]) < b.s[1] / 2 && block.position.z > b.h) zs = Math.max(zs, b.h + h);
  falling = { v: 0, z1: zs, q0: block.quaternion.clone(), q1, u: 0 };
}
function blockStep(dt) {
  if (settle) {
    settle.u = Math.min(1, settle.u + dt / 0.2);
    block.position.lerpVectors(settle.p0, settle.p1, ease(settle.u));
    block.quaternion.slerpQuaternions(settle.q0, settle.q1, ease(settle.u));
    if (settle.u >= 1) { settle = null; landed(); }
  }
  if (falling) {
    falling.v += 9.8 * dt;
    block.position.z = Math.max(falling.z1, block.position.z - falling.v * dt);
    falling.u = Math.min(1, falling.u + dt / 0.25);
    block.quaternion.slerpQuaternions(falling.q0, falling.q1, ease(falling.u));
    if (block.position.z <= falling.z1 && falling.u >= 1) { falling = null; landed(); }
  }
}
function landed() {
  const t = ROOM.tables[1], { x, y, z } = block.position;
  if (Math.abs(x - t.c[0]) < TB.w / 2 && Math.abs(y - t.c[1]) < TB.d / 2 && z > TB.z) delivered();
  else if (!blockHome()) toast(z > 0.5 ? 'Set down. The far table is the goal.' : 'Dropped on the floor. Press R to reset it.');
}

// IK: damped least squares on the grasp point's position and the fingers pointing down
const ikP = new THREE.Vector3(), ikD = new THREE.Vector3(), wInv = new THREE.Matrix4();
function fkGrasp(q, roll) {
  for (let i = 0; i < 4; i++) setJoint(VARS[i], q[i]);
  setJoint(VARS[4], roll);
  jaw.updateWorldMatrix(true, false);
  wInv.copy(world.matrixWorld).invert();
  ikP.copy(GRASP).applyMatrix4(jaw.matrixWorld).applyMatrix4(wInv);
  ikD.copy(TIP).transformDirection(jaw.matrixWorld).transformDirection(wInv);
  return [ikP.x, ikP.y, ikP.z, ikD.x * 0.12, ikD.y * 0.12];
}
function ikSolve(q, target, iters) {
  let err = 0;
  for (let it = 0; it < iters; it++) {
    const f0 = fkGrasp(q, arm.roll);
    const r = [target.x - f0[0], target.y - f0[1], target.z - f0[2], -f0[3], -f0[4]];
    err = Math.hypot(r[0], r[1], r[2]);
    const Jm = [];
    for (let j = 0; j < 4; j++) {
      const qq = q.slice(); qq[j] += 1e-3;
      const f = fkGrasp(qq, arm.roll);
      Jm.push(f.map((v, k) => (v - f0[k]) / 1e-3));
    }
    // (J^T J + l^2 I) dq = J^T r
    const A = [0, 1, 2, 3].map((a) => [0, 1, 2, 3].map((b) => Jm[a].reduce((s, v, k) => s + v * Jm[b][k], 0) + (a === b ? 0.0025 : 0)));
    const bv = [0, 1, 2, 3].map((a) => Jm[a].reduce((s, v, k) => s + v * r[k], 0));
    const dq = solve4(A, bv);
    for (let j = 0; j < 4; j++) q[j] = clamp(q[j] + clamp(dq[j], -0.2, 0.2), LIM[j][0], LIM[j][1]);
  }
  return err;
}
function solve4(A, b) {
  const n = 4, m = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    [m[c], m[p]] = [m[p], m[c]];
    const d = m[c][c] || 1e-9;
    for (let r = 0; r < n; r++) if (r !== c) { const f = m[r][c] / d; for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k]; }
  }
  return m.map((row, i) => row[n] / (row[i] || 1e-9));
}
const reach = { target: new THREE.Vector3(), z: TB.z + 0.06, err: 0, q: null };
function setReach(on) {
  if (on && busy()) { toast('Busy. The arm is working.'); return; }
  if (on) {
    arm.mode = 'reach';
    reach.q = (held ? arm.q : qOf(PICK[0].pose)).slice();
    robot.updateMatrixWorld(true);
    jaw.localToWorld(reach.target.copy(GRASP)); world.worldToLocal(reach.target);
    if (!held) { const [ax, ay] = axleOf(S.x, S.y, S.a); reach.target.set(ax - Math.cos(S.a) * 0.42, ay - Math.sin(S.a) * 0.42, reach.z); }
    reach.target.z = reach.z = clamp(reach.target.z, TB.z + 0.015, 1.05);
    toast(coarse ? 'Reach: tap where the gripper should go' : 'Reach: move the cursor, scroll for height, space or click to grip');
  } else if (arm.mode === 'reach') {
    arm.mode = 'idle';
    arm.qT = (held ? arm.q : REST).slice();
  }
  reachMark.visible = arm.mode === 'reach';
  controls.enableZoom = engaged && camMode === 'follow' && arm.mode !== 'reach';
  ui.sync();
}
function gripToggle() {
  if (busy()) return;
  setJaw(arm.jawT > 0.5 ? 0 : 1);
}
function setJaw(v) {
  const was = arm.jawT;
  arm.jawT = v;
  if (v < 0.3 && was >= 0.3 && !held) {   // closing: is the block between the fingers?
    robot.updateMatrixWorld(true);
    jaw.localToWorld(tmpV.copy(GRASP)); world.worldToLocal(tmpV);
    if (block.parent === world && !falling && !settle && tmpV.distanceTo(block.position) < 0.024) {
      jaw.attach(block); held = 'hand'; mission.byHand = true; startTimer();
      toast('Got it. Now take it to the far table.');
    }
  }
  if (v > 0.5 && was <= 0.5 && held) release(null);
}

// ---------- mission ----------
function startTimer() { if (!mission.running && !mission.done) mission.running = true; }
function delivered() {
  if (mission.done) return;
  mission.done = true; mission.running = false;
  const t = mission.t;
  const best = !mission.best || t < mission.best;
  if (best) { mission.best = t; localStorage.setItem('xlr-best', t.toFixed(2)); }
  toast(`Delivered in ${fmt(t)}${best ? ' · new best' : ''}`, 4);
  award('courier');
  if (!mission.usedAuto) award('pilot');
  if (mission.byHand) award('hands');
  if (t < 25) award('speed');
}
function fetchAction() {
  if (busy()) return;
  if (mission.done) { resetAll(); return; }
  if (held) {
    toast('Taking it to the far table');
    if (arm.mode === 'reach') setReach(false);
    dockAt(DOCK.B, () => { toast('Setting it down'); playArm(PLACE, () => { stopAuto(); }); }, 'Carrying it to the far table');
    return;
  }
  if (!blockHome()) { toast('I only know the planned grasp from its spot. Press R, or grab it in reach mode.'); return; }
  if (arm.mode === 'reach') setReach(false);
  startTimer();
  dockAt(DOCK.A, () => { toast('Picking it up'); playArm(PICK, () => { stopAuto(); arm.qT = CARRY.slice(); toast('Now drive it to the far table, or press E'); }); }, 'Driving to the block');
}
function resetAll() {
  stopAuto(); exploring = false;
  arm.mode = 'idle'; arm.seq = null; arm.q = REST.slice(); arm.qT = REST.slice(); arm.jaw = arm.jawT = 0;
  resetBlock();
  [S.x, S.y, S.a] = START; S.v = S.w = 0;
  applyBase();
  Object.assign(mission, { t: 0, running: false, done: false, usedAuto: false, byHand: false });
  reachMark.visible = false;
  ui.sync();
  toast('Reset. The block is back on the near table.');
}
function award(id) {
  if (badges.has(id)) return;
  badges.add(id);
  localStorage.setItem('xlr-badges', JSON.stringify([...badges]));
  const b = root.querySelector(`.badge[data-b="${id}"]`);
  if (b) { b.classList.add('got', 'pop'); setTimeout(() => b.classList.remove('pop'), 1200); }
  setTimeout(() => toast(`Badge: ${b ? b.querySelector('b').textContent : id}`, 3), 900);
}

// ---------- exploring: drive to the nearest frontier between mapped and unseen floor, look around ----------
const tried = [];
function frontierGoal() {
  const [ax, ay] = axleOf(S.x, S.y, S.a);
  const s = nearestFree(...cellOf(ax, ay));
  if (!s) return null;
  const seen = map.seen;
  gScore.fill(Infinity);
  const open = Heap(), si = s[1] * MW + s[0];
  gScore[si] = 0; open.push(si, 0);
  const isFrontier = (i, c, r) => {
    if (seen[i] !== 1) return false;
    let n = 0;
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
      const cc = c + dc, rr = r + dr;
      if (inGrid(cc, rr) && !seen[rr * MW + cc] && !occ[rr * MW + cc]) n++;
    }
    return n >= 4;
  };
  while (open.size) {
    const i = open.pop(), c = i % MW, r = (i / MW) | 0;
    const [x, y] = cellXY(c, r);
    if (gScore[i] * RES > 0.5 && isFrontier(i, c, r) && !tried.some(([tx, ty]) => Math.hypot(tx - x, ty - y) < 0.4)) return [x, y];
    for (const [dc, dr, len] of NB) {
      const cc = c + dc, rr = r + dr;
      if (!inGrid(cc, rr)) continue;
      const j = rr * MW + cc;
      if (blocked[j]) continue;
      const t = gScore[i] + len * cost[j];
      if (t < gScore[j]) { gScore[j] = t; open.push(j, t); }
    }
  }
  return null;
}
function exploreNext() {
  if (!exploring) return;
  const pct = map.free / map.total;
  const g = pct < 0.985 ? frontierGoal() : null;
  if (!g) { exploring = false; stopAuto(pct > 0.9 ? `Map done · ${Math.round(pct * 100)}% of the floor seen` : 'Nothing left I can reach'); ui.sync(); return; }
  tried.push(g);
  if (!goTo(g[0], g[1], { quiet: true, label: 'Exploring', then: () => { auto = { kind: 'spin', left: Math.PI * 2, then: exploreNext, label: 'Looking around' }; } })) {
    exploreNext();
  }
}
function setExplore(on) {
  if (on && busy()) { toast('Busy. The arm is working.'); return; }
  exploring = on;
  if (on) {
    if (arm.mode === 'reach') setReach(false);
    tried.length = 0;
    toast('Exploring: look around, then head for the edge of the map');
    stopAuto();
    const go = () => { auto = { kind: 'spin', left: Math.PI * 2, then: exploreNext, label: 'Looking around' }; };
    if (dockedAt()) goTo(...axleOf(...preDock(dockedAt())), { quiet: true, then: go }); else go();
  }
  else stopAuto();
  ui.sync();
}

// ---------- driving ----------
const VMAX = 0.55, VREV = 0.3, WMAX = 1.5, ACC = 1.4, WACC = 5;
let bumpT = 0;
function pts() { return held === 'auto' ? PTS_CARRY : arm.mode === 'idle' && !held ? PTS_REST : PTS_LOW; }
function driveStep(dt) {
  let tv = 0, tw = 0, manual = false;
  const kv = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
  const kw = (keys.has('a') || keys.has('arrowleft') ? 1 : 0) - (keys.has('d') || keys.has('arrowright') ? 1 : 0);
  if (kv || kw || joy.on) {
    manual = true;
    const jv = joy.on ? -joy.y : kv, jw = joy.on ? -joy.x : kw;
    tv = jv > 0 ? jv * VMAX : jv * VREV;
    tw = jw * WMAX * (1 - 0.35 * Math.abs(jv));
  }
  if (manual && busy()) { manual = false; tv = tw = 0; if (!ui.busyToast) { ui.busyToast = true; toast('Busy. The arm is working.'); } }
  else if (!manual) ui.busyToast = false;
  if (manual && auto) { stopAuto(exploring ? 'Exploring stopped. You have the wheel.' : null); exploring = false; ui.sync(); }
  if (manual) startTimer();
  for (const k of released) keys.delete(k);
  released.clear();

  if (auto && !manual) [tv, tw] = autoStep(dt);
  if (auto?.kind === 'roll') { S.v = S.w = 0; return; }

  S.v += clamp(tv - S.v, -ACC * dt, ACC * dt);
  S.w += clamp(tw - S.w, -WACC * dt, WACC * dt);
  if (Math.abs(S.v) < 1e-4 && Math.abs(S.w) < 1e-4) return;
  const P = pts(), am = S.a + (S.w * dt) / 2;
  const [ax, ay] = axleOf(S.x, S.y, S.a);
  const cand = (v, w) => { const a1 = S.a + w * dt; const [x, y] = poseFromAxle(ax - Math.cos(am) * v * dt, ay - Math.sin(am) * v * dt, a1); return [x, y, a1]; };
  const tries = [cand(S.v, S.w), cand(0, S.w), cand(S.v, 0)];
  let now = -1;
  for (let k = 0; k < tries.length; k++) {
    const c = tries[k], h = hits(...c, P);
    if (h) { if (now < 0) now = hits(S.x, S.y, S.a, P); if (!(now > 0 && h <= now)) continue; }
    [S.x, S.y, S.a] = c;
    S.a = wrap(S.a);
    if (k === 1) S.v *= 0.5;
    if (k === 2) S.w *= 0.5;
    if (k) bump(dt);
    applyBase();
    return;
  }
  S.v = 0; S.w = 0;
  bump(dt);
}
function bump(dt) {
  bumpT += dt;
  if (auto) {
    auto.stuck = (auto.stuck || 0) + dt;
    // stuck on the way: back up a little and plan again from there, a few times, before giving up
    if (auto.kind === 'go' && auto.stuck > 0.3 && auto.tries < 4) { const j = auto; auto = { kind: 'back', t: 0.8, w: [0, 0.5, -0.5, 0][j.tries], resume: j }; }
    else if (auto.kind === 'back') { const j = auto.resume; auto = null; goTo(...j.goal, { ...j.opts, tries: j.tries + 1, quiet: true }); }
    else if (auto.stuck > 0.8) { exploring = false; stopAuto('Blocked. Drive me out a little and try again.'); ui.sync(); }
  }
  if (bumpT > 0.15) { view.classList.remove('bumped'); void view.offsetWidth; view.classList.add('bumped'); bumpT = -0.6; }
}
function autoStep(dt) {
  const j = auto;
  if (j.kind === 'roll') {
    j.u = Math.min(1, j.u + dt / j.T);
    const f = ease(j.u);
    S.x = j.from[0] + (j.to[0] - j.from[0]) * f;
    S.y = j.from[1] + (j.to[1] - j.from[1]) * f;
    S.a = j.from[2] + wrap(j.to[2] - j.from[2]) * f;
    applyBase();
    if (j.u >= 1) { S.a = j.to[2]; auto = { kind: 'hold' }; j.then?.(); }
    return [0, 0];
  }
  if (j.kind === 'hold') return [0, 0];
  if (j.kind === 'back') {
    if ((j.t -= dt) <= 0) { auto = null; goTo(...j.resume.goal, { ...j.resume.opts, tries: j.resume.tries + 1, quiet: true }); return [0, 0]; }
    return [-0.2, j.w];
  }
  if (j.kind === 'turn') {
    const e = wrap(j.yaw - S.a);
    if (Math.abs(e) < 0.02 && Math.abs(S.w) < 0.15) { auto = null; j.then?.(); return [0, 0]; }
    return [0, clamp(3 * e, -1.2, 1.2)];
  }
  if (j.kind === 'spin') {
    j.left -= Math.abs(S.w) * dt;
    if (j.left <= 0) { auto = null; j.then?.(); return [0, 0]; }
    return [0, 1.1];
  }
  // go: pure pursuit on the axle point
  const [ax, ay] = axleOf(S.x, S.y, S.a), P = j.path, end = P[P.length - 1];
  const dEnd = Math.hypot(end[0] - ax, end[1] - ay);
  while (j.i < P.length - 1 && Math.hypot(P[j.i][0] - ax, P[j.i][1] - ay) < 0.32) j.i++;
  // lookahead point: on the segment toward P[i]
  const tgt = P[j.i];
  if (dEnd < 0.035) {
    showRoute(null);
    if (j.yaw !== undefined) { auto = { kind: 'turn', yaw: j.yaw, then: j.then, label: 'Lining up' }; return [0, 0]; }
    auto = null; j.then?.(); return [0, 0];
  }
  const e = wrap(Math.atan2(tgt[1] - ay, tgt[0] - ax) - heading());
  // a short hop to a point behind: reverse instead of turning around (backing out from a table)
  const dT = Math.hypot(tgt[0] - ax, tgt[1] - ay);
  if (Math.abs(e) > 2.4 && dT < 0.9 && (j.i === P.length - 1 || j.rev)) {
    j.rev = true;
    const eb = wrap(e - Math.PI);
    return [-VREV * Math.cos(eb) * clamp(dEnd / 0.3 + 0.2, 0, 1), clamp(3 * eb, -1, 1)];
  }
  j.rev = false;
  if (Math.abs(e) > 0.55) return [0, clamp(3 * e, -1.3, 1.3)];
  const v = VMAX * 0.9 * Math.cos(e) * clamp(dEnd / 0.45 + 0.12, 0, 1);
  return [v, clamp(3 * e, -1.3, 1.3)];
}

// ---------- head: where the depth camera looks ----------
const look = new THREE.Vector3(), hp = new THREE.Vector3();
let pan = 0, tilt = 0.35, sweepT = 0, idleT = 0;
const cursorFloor = { x: 0, y: 0, t: -1e9 };
function headStep(dt) {
  const k = 1 - Math.exp(-dt * 4);
  let tp = 0, tt = 0.35;
  sweepT += dt;
  idleT = Math.abs(S.v) + Math.abs(S.w) > 0.02 || auto ? 0 : idleT + dt;
  const lookAt = (x, y, z) => {
    look.set(x, y, z); world.localToWorld(look);
    chassis.worldToLocal(look);
    chassis.worldToLocal(headCam.getWorldPosition(hp));
    const d = look.sub(hp);
    tp = Math.atan2(-d.y, -d.x);
    tt = clamp(Math.atan2(-d.z, Math.hypot(d.x, d.y)), -0.7, 1.4);
  };
  if (arm.mode === 'reach' || arm.mode === 'seq' || arm.mode === 'joint') {
    robot.updateMatrixWorld(true);
    jaw.localToWorld(look.copy(GRASP)); world.worldToLocal(look);
    lookAt(look.x, look.y, look.z);
  } else if (auto?.kind === 'go' && !exploring) {
    const t = auto.path[Math.min(auto.i, auto.path.length - 1)];
    lookAt(t[0], t[1], 0.2);
  } else if (exploring || auto?.kind === 'spin') {
    tp = 0.85 * Math.sin(sweepT * 1.3); tt = 0.3;
  } else if (performance.now() - cursorFloor.t < 2500) {
    lookAt(cursorFloor.x, cursorFloor.y, 0.1);
  } else if (idleT > 1.5) {
    tp = 0.9 * Math.sin((idleT - 1.5) * 0.7); tt = 0.32;
  } else {
    tp = clamp(S.w * 0.5, -0.7, 0.7); tt = 0.32;
  }
  pan += wrap(tp - pan) * k;
  tilt += (tt - tilt) * k;
  setJoint('head_pan_joint', clamp(pan, -2.4, 2.4));
  setJoint('head_tilt_joint', tilt);
}

// ---------- arm each frame ----------
function armStep(dt) {
  if (arm.mode === 'seq') armSeqStep(dt);
  else {
    if (arm.mode === 'reach') {
      reach.err = ikSolve(reach.q, reach.target, 6);
      arm.qT = [...reach.q.slice(0, 4), arm.roll];
    }
    const k = 1 - Math.exp(-dt * 7), cap = 2.4 * dt;
    arm.q = arm.q.map((x, i) => x + clamp((arm.qT[i] - x) * k, -cap, cap));
    arm.jaw += clamp(arm.jawT - arm.jaw, -dt * 3, dt * 3);
  }
  setPose(arm.q, arm.jaw);
  if (arm.mode === 'reach') {
    reachMark.position.copy(reach.target);
    reachDrop.scale.z = reach.target.z - (onTable(reach.target.x, reach.target.y) ? TB.z : 0);
    reachMark.children.forEach((c) => { c.material.opacity = reach.err < 0.012 ? 1 : 0.35; });
  }
}
const onTable = (x, y) => ROOM.tables.some((t) => Math.abs(x - t.c[0]) < TB.w / 2 && Math.abs(y - t.c[1]) < TB.d / 2);

// ---------- camera ----------
const camTarget = new THREE.Vector3(), prevT = new THREE.Vector3(), cp = new THREE.Vector3(), fwd = new THREE.Vector3();
const FOLLOW_DIR = new THREE.Vector3(-1.2, 1.55, 1.25).normalize();
function robotSpot(out) { return chassis.getWorldPosition(out).setY(0.45); }
function fitK() { return Math.max(1, 1.2 / camera.aspect) ** 0.8; }
function placeCam(snap) {
  const k = snap ? 1 : 1 - Math.exp(-1 / 60 * 3);
  if (camMode === 'follow') {
    prevT.copy(camTarget);
    camTarget.lerp(robotSpot(cp), snap ? 1 : 0.08);
    if (camMoved && !snap) { const d = camTarget.clone().sub(prevT); camera.position.add(d); controls.target.add(d); }
    else { camera.position.copy(camTarget).addScaledVector(FOLLOW_DIR, 6.3 * fitK()); controls.target.copy(camTarget); }
  } else if (camMode === 'chase') {
    robotSpot(cp);
    fwd.set(-Math.cos(S.a), 0, Math.sin(S.a));      // ROS forward (-cos a, -sin a) in three.js
    const want = cp.clone().addScaledVector(fwd, -3.1 * fitK()).setY(2.7);   // over the robot's shoulders
    camera.position.lerp(want, snap ? 1 : k * 2);
    controls.target.lerp(cp.clone().addScaledVector(fwd, 1.4).setY(0.1), snap ? 1 : k * 2);
  } else {
    const c = new THREE.Vector3((mx0 + mx1) / 2, 0, -(my0 + my1) / 2);
    const half = Math.max((my1 - my0) / 2, (mx1 - mx0) / 2 / camera.aspect) * 1.12;
    const want = c.clone().setY(half / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    camera.position.lerp(want.setZ(c.z + 0.001), snap ? 1 : k * 2);
    controls.target.lerp(c, snap ? 1 : k * 2);
  }
  camera.lookAt(controls.target);
}
function setCam(m) {
  camMode = m;
  controls.enabled = m === 'follow';
  camMoved = false;
  controls.enableZoom = engaged && m === 'follow' && arm.mode !== 'reach';
  if (m === 'top') camera.up.set(0, 0, -1); else camera.up.set(0, 1, 0);   // top view: +y (ROS) points up the screen
  ui.sync();
}

// ---------- input ----------
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function pointerToNdc(e) { const r = view.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); }
function floorHit(e, h = 0) {
  pointerToNdc(e);
  ray.setFromCamera(ndc, camera);
  floorPlane.constant = -h;
  const p = new THREE.Vector3();
  if (!ray.ray.intersectPlane(floorPlane, p)) return null;
  world.worldToLocal(p);
  return p;
}
let down = null;
view.addEventListener('pointerdown', (e) => {
  if (e.target.closest('button, .joy, input, a')) return;
  down = { x: e.clientX, y: e.clientY, t: performance.now(), first: !engaged };
  if (!engaged) engage();
});
controls.addEventListener('start', () => { camMoved = true; });
view.addEventListener('pointerup', (e) => {
  if (!down || e.target.closest('button, .joy, input, a')) { down = null; return; }
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), dt = performance.now() - down.t, first = down.first;
  down = null;
  if (moved > 7 || dt > 600 || first) return;   // the first click only takes control
  onClick(e);
});
function onClick(e) {
  if (arm.mode === 'reach') {
    if (coarse) { const p = floorHit(e, reach.z); if (p) reach.target.set(p.x, p.y, reach.z); return; }
    gripToggle(); return;
  }
  pointerToNdc(e);
  ray.setFromCamera(ndc, camera);
  if (ray.intersectObject(block, false).length) { fetchAction(); return; }
  const tB = ROOM.tables[1];
  const p = floorHit(e);
  if (!p) return;
  if (held && Math.abs(p.x - tB.c[0]) < TB.w / 2 + 0.05 && Math.abs(p.y - tB.c[1]) < TB.d / 2 + 0.05) { fetchAction(); return; }
  if (p.x < mx0 || p.x > mx1 || p.y < my0 || p.y > my1) return;
  if (exploring) { exploring = false; }
  if (goTo(p.x, p.y)) toast(held ? 'Driving (with the block)' : 'Driving there');
  ui.sync();
}
view.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  if (arm.mode === 'reach') {
    const p = floorHit(e, reach.z);
    if (p) reach.target.set(p.x, p.y, reach.z);
    hoverMark.visible = false;
    return;
  }
  const p = floorHit(e);
  if (p && p.x > mx0 && p.x < mx1 && p.y > my0 && p.y < my1) {
    hoverMark.position.set(p.x, p.y, 0.01); hoverMark.visible = engaged;
    cursorFloor.x = p.x; cursorFloor.y = p.y; cursorFloor.t = performance.now();
  } else hoverMark.visible = false;
});
view.addEventListener('pointerleave', () => { hoverMark.visible = false; });
view.addEventListener('wheel', (e) => {
  if (arm.mode !== 'reach' || !engaged) return;
  e.preventDefault();
  reach.z = clamp(reach.z - e.deltaY * 0.0006, TB.z + 0.015, 1.05);
  reach.target.z = reach.z;
}, { passive: false });

function engage() {
  engaged = true;
  view.classList.add('engaged');
  if (coarse) view.style.touchAction = 'none';
  if (document.activeElement !== view && !view.contains(document.activeElement)) view.focus({ preventScroll: true });
  controls.enableZoom = camMode === 'follow' && arm.mode !== 'reach';
}
function disengage() {
  engaged = false;
  view.classList.remove('engaged');
  view.style.touchAction = '';
  keys.clear();
  controls.enableZoom = false;
}
const console_ = $('.console');
console_.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target.matches('input[type=range]') && k.startsWith('arrow')) return;
  if (!engaged) engage();
  const driveKeys = ['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'];
  if (driveKeys.includes(k)) { keys.add(k); released.delete(k); e.preventDefault(); return; }
  if (e.repeat) return;
  const acts = { e: fetchAction, x: () => setExplore(!exploring), r: resetAll, f: () => setReach(arm.mode !== 'reach'), c: cycleCam, escape: disengage,
    ' ': () => (arm.mode === 'reach' || arm.mode === 'joint' ? gripToggle() : (S.v = 0, S.w = 0, stopAuto(), exploring = false, ui.sync())),
    1: () => setCam('follow'), 2: () => setCam('chase'), 3: () => setCam('top') };
  if (acts[k]) { acts[k](); e.preventDefault(); }
});
console_.addEventListener('keyup', (e) => released.add(e.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());
view.addEventListener('blur', (e) => { if (!console_.contains(e.relatedTarget)) keys.clear(); });
function cycleCam() { setCam({ follow: 'chase', chase: 'top', top: 'follow' }[camMode]); }

// the on-screen stick (touch screens)
const joyEl = $('.joy'), knob = joyEl.querySelector('i');
joyEl.addEventListener('pointerdown', (e) => {
  e.stopPropagation();
  try { joyEl.setPointerCapture(e.pointerId); } catch { /* synthetic or already released */ }
  if (!engaged) engage();
  joy.on = true; moveJoy(e);
});
joyEl.addEventListener('pointermove', (e) => { if (joy.on) moveJoy(e); });
const endJoy = () => { joy.on = false; joy.x = joy.y = 0; knob.style.transform = ''; };
joyEl.addEventListener('pointerup', endJoy);
joyEl.addEventListener('pointercancel', endJoy);
function moveJoy(e) {
  const r = joyEl.getBoundingClientRect(), R0 = r.width / 2;
  let dx = (e.clientX - r.left - R0) / R0, dy = (e.clientY - r.top - R0) / R0;
  const m = Math.hypot(dx, dy);
  if (m > 1) { dx /= m; dy /= m; }
  joy.x = Math.abs(dx) < 0.12 ? 0 : dx; joy.y = Math.abs(dy) < 0.12 ? 0 : dy;
  knob.style.transform = `translate(${dx * R0 * 0.6}px, ${dy * R0 * 0.6}px)`;
}

// buttons
const ACTIONS = {
  fetch: fetchAction, explore: () => setExplore(!exploring), reset: resetAll, reach: () => setReach(arm.mode !== 'reach'),
  fold: () => { if (busy()) return; if (arm.mode === 'reach') setReach(false); arm.mode = 'idle'; arm.qT = (held === 'auto' ? CARRY : REST).slice(); ui.sync(); },
  grip: gripToggle, clearmap: () => { map.clear(); tried.length = 0; toast('Map cleared'); },
  cam: cycleCam, 'cam-follow': () => setCam('follow'), 'cam-chase': () => setCam('chase'), 'cam-top': () => setCam('top'),
  done: disengage, home: () => { goTo(...axleOf(...START), { yaw: START[2] }); },
};
root.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  e.preventDefault();
  if (b.dataset.act !== 'done' && !engaged) engage();
  ACTIONS[b.dataset.act]?.();
  if (!coarse && b.dataset.act !== 'done') view.focus({ preventScroll: true });
});
window.addEventListener('play:act', (e) => { root.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' }); engage(); ACTIONS[e.detail]?.(); });

// minimap: the same occupancy grid, plus the robot, its route and the block
const mini = $('#minimap'), mctx = mini.getContext('2d');
mini.width = MW * 2; mini.height = MH * 2;
mini.addEventListener('click', (e) => {
  const r = mini.getBoundingClientRect();
  const x = mx0 + ((e.clientX - r.left) / r.width) * (mx1 - mx0), y = my1 - ((e.clientY - r.top) / r.height) * (my1 - my0);
  if (!engaged) engage();
  if (exploring) exploring = false;
  if (arm.mode === 'reach') setReach(false);
  goTo(x, y) && toast('Driving there');
  ui.sync();
});
const toPx = (x, y) => [((x - mx0) / (mx1 - mx0)) * mini.width, ((my1 - y) / (my1 - my0)) * mini.height];
function drawMini() {
  const W = mini.width, H = mini.height;
  mctx.clearRect(0, 0, W, H);
  mctx.fillStyle = 'rgba(10,38,72,.9)';
  mctx.fillRect(0, 0, W, H);
  mctx.imageSmoothingEnabled = false;
  mctx.drawImage(map.canvas, 0, 0, W, H);
  if (route.visible && auto?.path) {
    mctx.strokeStyle = '#ffcf5c'; mctx.lineWidth = 2; mctx.setLineDash([5, 4]);
    mctx.beginPath();
    auto.path.forEach(([x, y], i) => { const [px, py] = toPx(x, y); i ? mctx.lineTo(px, py) : mctx.moveTo(px, py); });
    mctx.stroke(); mctx.setLineDash([]);
  }
  // the block
  const bp = new THREE.Vector3();
  block.getWorldPosition(bp); world.worldToLocal(bp);
  const [bx, by] = toPx(bp.x, bp.y);
  mctx.fillStyle = '#ffcf5c'; mctx.fillRect(bx - 4, by - 4, 8, 8);
  // goal table
  const t = ROOM.tables[1], [tx, ty] = toPx(t.c[0] - TB.w / 2, t.c[1] + TB.d / 2);
  mctx.strokeStyle = held ? '#ffcf5c' : 'rgba(255,207,92,.45)'; mctx.lineWidth = 2; mctx.setLineDash([4, 3]);
  mctx.strokeRect(tx, ty, (TB.w / (mx1 - mx0)) * W, (TB.d / (my1 - my0)) * H); mctx.setLineDash([]);
  // the robot: a footprint and a heading tick
  const [ax, ay] = axleOf(S.x, S.y, S.a), [px, py] = toPx(ax, ay), h = heading();
  mctx.save();
  mctx.translate(px, py); mctx.rotate(-h);
  mctx.fillStyle = 'rgba(243,248,255,.9)'; mctx.strokeStyle = '#0f3561'; mctx.lineWidth = 1.5;
  mctx.beginPath(); mctx.moveTo(16, 0); mctx.lineTo(-9, 10); mctx.lineTo(-5, 0); mctx.lineTo(-9, -10); mctx.closePath(); mctx.fill(); mctx.stroke();
  mctx.restore();
  // the camera's field of view
  mctx.fillStyle = 'rgba(255,207,92,.12)';
  const hy = h + pan;
  mctx.beginPath(); mctx.moveTo(px, py);
  for (const s of [-1, 1]) { const a = hy + s * 0.76; mctx.lineTo(px + Math.cos(a) * 70, py - Math.sin(a) * 70); }
  mctx.closePath(); mctx.fill();
}

// ---------- UI ----------
const ui = {
  busyToast: false,
  pct: $('#play-pct'), timer: $('#play-timer'), best: $('#play-best'), mode: $('#play-mode'), tele: $('#play-tele'),
  hint: $('#play-hint'), fetchBtns: $$('[data-act=fetch]'), sliders: $$('.joint input'),
  sync() {
    this.fetchBtns.forEach((b) => { b.querySelector('span').textContent = mission.done ? 'Again' : held ? 'Deliver' : 'Pick up'; });
    $$('[data-act=explore]').forEach((b) => b.classList.toggle('on', exploring));
    $$('[data-act=reach]').forEach((b) => b.classList.toggle('on', arm.mode === 'reach'));
    $$('[data-act^=cam-]').forEach((b) => b.classList.toggle('on', b.dataset.act === 'cam-' + camMode));
    root.querySelectorAll('.badge').forEach((b) => b.classList.toggle('got', badges.has(b.dataset.b)));
    this.best.textContent = mission.best ? fmt(mission.best) : '—';
  },
  frame() {
    const pct = Math.round((100 * map.free) / map.total);
    this.pct.textContent = pct + '%';
    if (pct >= 95) award('map');
    this.timer.textContent = fmt(mission.t);
    this.timer.classList.toggle('run', mission.running);
    const [ax, ay] = axleOf(S.x, S.y, S.a);
    const mode = arm.mode === 'seq' ? 'ARM' : auto?.kind === 'roll' ? 'DOCKING' : exploring ? 'EXPLORING' : auto ? 'AUTOPILOT' : arm.mode === 'reach' ? 'REACH' : 'MANUAL';
    this.mode.textContent = mode;
    this.mode.dataset.m = mode;
    this.tele.textContent = `x ${ax.toFixed(2)}  y ${ay.toFixed(2)}  θ ${String(Math.round(((heading() * 180) / Math.PI + 360) % 360)).padStart(3, ' ')}°  v ${S.v.toFixed(2)} m/s`;
    // the mission's steps
    const nearA = Math.hypot(ax - axleOf(...DOCK.A)[0], ay - axleOf(...DOCK.A)[1]) < 0.6;
    const nearB = Math.hypot(ax - axleOf(...DOCK.B)[0], ay - axleOf(...DOCK.B)[1]) < 0.6;
    const st = { reach: mission.done || held || nearA, pick: mission.done || !!held, carry: mission.done || (held && nearB), place: mission.done };
    for (const [k, v] of Object.entries(st)) root.querySelector(`.steps [data-s=${k}]`)?.classList.toggle('done', !!v);
    let hint;
    if (!engaged) hint = '';   // the centre cue says it
    else if (busy()) hint = auto?.kind === 'roll' ? 'Docking at the table' : held ? 'Working the arm' : 'Working the arm';
    else if (arm.mode === 'reach') hint = held ? 'Space or click to let go · F to leave reach mode' : 'Lower the gripper onto the block (scroll), then space or click';
    else if (mission.done) hint = 'Delivered · E or R to go again';
    else if (held) hint = 'E · deliver it to the far table (dashed outline)';
    else hint = coarse ? 'Stick to drive · tap the floor to go · Pick up to fetch' : 'WASD to drive · click the floor to go · E to fetch the block';
    if (hint !== this._hint) { this.hint.textContent = this._hint = hint; }
    if (!this._dragging) this.sliders.forEach((s, i) => {
      if (i < 5) s.value = arm.q[i].toFixed(3); else s.value = arm.jaw.toFixed(3);
      s.disabled = busy();
      s.nextElementSibling.textContent = i < 5 ? `${Math.round((arm.q[i] * 180) / Math.PI)}°` : `${Math.round(arm.jaw * 100)}%`;
    });
  },
};
// sliders: direct joint control
ui.sliders.forEach((s, i) => {
  if (i < 5) { s.min = LIM[i][0]; s.max = LIM[i][1]; } else { s.min = 0; s.max = 1; }
  s.step = 0.01;
  s.addEventListener('pointerdown', () => { ui._dragging = true; });
  s.addEventListener('pointerup', () => { ui._dragging = false; });
  s.addEventListener('change', () => { ui._dragging = false; });
  s.addEventListener('input', () => {
    if (busy()) return;
    if (!engaged) engage();
    if (i === 5) { setJaw(+s.value); return; }
    if (arm.mode === 'reach') setReach(false);
    arm.mode = 'joint';
    arm.qT[i] = +s.value;
    if (i === 4) arm.roll = +s.value;
    s.nextElementSibling.textContent = `${Math.round((+s.value * 180) / Math.PI)}°`;
  });
});
void JAW_LIM; void OPEN; void CLOSED;
const toastEl = $('#play-toast');
let toastT = 0;
function toast(msg, sec = 2.4) {
  toastEl.textContent = msg;
  toastEl.classList.add('on');
  toastT = sec;
}
const fmt = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(1).padStart(4, '0')}`;

// ---------- start ----------
resetBlock();
applyBase();
setPose(REST, 0);
robot.updateMatrixWorld(true);
let visible = false;
function layout() {
  const w = view.clientWidth, h = view.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  placeCam(true);
}
new ResizeObserver(layout).observe(view);
layout();
new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (!visible) keys.clear(); }, { rootMargin: '100px' }).observe(view);
setCam('follow');
ui.sync();
renderer.compile(scene, camera);

function tick(dt) {
  driveStep(dt);
  armStep(dt);
  headStep(dt);
  blockStep(dt);
  robot.updateMatrixWorld(true);
  scan(map, headCam, world);
  if (mission.running) mission.t += dt;
}
let tUi = 0, tMini = 0;
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (!visible) return;
  draftTick();
  tick(dt);
  placeCam(false);
  if (camMode === 'follow') controls.update();
  renderer.render(scene, camera);
  if ((tUi += dt) > 0.1) { tUi = 0; ui.frame(); }
  if ((tMini += dt) > 0.1) { tMini = 0; drawMini(); }
  if (toastT > 0 && (toastT -= dt) <= 0) toastEl.classList.remove('on');
});
root.classList.add('ready');
void cone; void along;

if (qs.has('debug')) window.__play = {
  THREE, S, arm, map, mission, get auto() { return auto; }, get held() { return held; }, get exploring() { return exploring; },
  R_IN, R_OUT, pts: { rest: PTS_REST.length / 3, carry: PTS_CARRY.length / 3, low: PTS_LOW.length / 3 }, hits, plan, goTo, fetchAction, setExplore, setReach, setJaw, reach, resetAll, keys,
  advance(sec) { for (let i = 0; i < sec * 60; i++) { tick(1 / 60); if (toastT > 0) toastT -= 1 / 60; } placeCam(true); renderer.render(scene, camera); ui.frame(); drawMini(); },
  collidesNow() { return hits(S.x, S.y, S.a, pts()); },
  place(x, y, a) { [S.x, S.y, S.a] = [x, y, a]; applyBase(); robot.updateMatrixWorld(true); },
  block,
};

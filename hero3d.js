// Three robot demos running at once, one per drawing sheet in the hero:
//   move (arm), map (base + depth camera), fetch (arm + base).
// Every demo has its own scene, robot copy and camera; they share one WebGL canvas behind the
// sheets, the robot's geometry and the materials. Tasks are plain data from tools/plan_tasks.py,
// checked frame by frame by tools/check_tasks.py.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const el = document.getElementById('hero-3d');
const sheets = [...el.querySelectorAll('.sheet')];
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const qs = new URLSearchParams(location.search);
const freeze = qs.get('pose');
const ACCENT = 0xffcf5c;

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.localClippingEnabled = true;
renderer.setScissorTest(true);
el.prepend(renderer.domElement);
// drafting reveal: every sheet's drawing builds up from the floor
const draft = new THREE.Plane(new THREE.Vector3(0, -1, 0), reduce ? 9 : 0);

const [gltf, demo] = await Promise.all([
  new GLTFLoader().loadAsync('assets/xlerobot-rig.glb?v=8'),
  fetch('assets/xlerobot-demo.json?v=14').then((r) => r.json()),
]);

// ---------- shared look: translucent blue solids with white drafted edges ----------
const fillMat = new THREE.MeshBasicMaterial({ color: 0x2a6fb5, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide, clippingPlanes: [draft] });
const edgeMat = new THREE.LineBasicMaterial({ color: 0xf3f8ff, transparent: true, opacity: 0.85, clippingPlanes: [draft] });
function blueprint(o) {
  o.material = fillMat;
  o.add(new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 28), edgeMat));
}
gltf.scene.traverse((o) => { if (o.isMesh) blueprint(o); });   // once; copies share these geometries
const blockMat = new THREE.MeshBasicMaterial({ color: ACCENT, clippingPlanes: [draft] });
const blockEdge = new THREE.LineBasicMaterial({ color: 0x0f3561, clippingPlanes: [draft] });
const gridMat = new THREE.LineBasicMaterial({ color: 0xf3f8ff, transparent: true, opacity: 0.18 });

const Z = new THREE.Vector3(0, 0, 1);
const clamp = THREE.MathUtils.clamp;
const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const POSES = demo.poses, REST = demo.rest, VARS = demo.vars, PATHS = demo.paths;
const ROOM = demo.room, TB = demo.table, BASE = demo.base;
const OPEN = demo.jaw_open, CLOSED = demo.jaw_closed;
const qOf = (name) => (name === 'rest' ? REST : POSES[name]);
const lerpArr = (a, b, f) => a.map((x, i) => x + (b[i] - x) * f);
function along(path, u) {   // piecewise-linear through a list of vectors (same as the checker)
  const m = path.length - 1, s = Math.min(u * m, m - 1e-9), i = Math.floor(s);
  return lerpArr(path[i], path[i + 1], s - i);
}
const FOV = THREE.MathUtils.degToRad(87), RANGE = 2.6, RAYS = 48;   // depth camera: 87 deg wide, mapped to 2.6 m
const RES = 0.025, [mx0, mx1, my0, my1] = ROOM.bounds;
const MW = Math.round((mx1 - mx0) / RES), MH = Math.round((my1 - my0) / RES);
// the room's obstacles on the map grid (shared by the mapping and fetch demos)
const occ = new Uint8Array(MW * MH);
{
  const fill = (x0, x1, y0, y1) => {
    for (let r = 0; r < MH; r++) for (let c = 0; c < MW; c++) {
      const x = mx0 + (c + 0.5) * RES, y = my1 - (r + 0.5) * RES;
      if (x > x0 && x < x1 && y > y0 && y < y1) occ[r * MW + c] = 1;
    }
  };
  for (const b of ROOM.boxes) fill(b.c[0] - b.s[0] / 2, b.c[0] + b.s[0] / 2, b.c[1] - b.s[1] / 2, b.c[1] + b.s[1] / 2);
  for (const t of ROOM.tables) fill(t.c[0] - TB.w / 2, t.c[0] + TB.w / 2, t.c[1] - TB.d / 2, t.c[1] + TB.d / 2);
}
const VIEW_TABLE = { pos: new THREE.Vector3(-2.1, 1.35, 1.55), target: new THREE.Vector3(-0.15, 0.6, 0.05) };
const ROOM_DIR = new THREE.Vector3(-1.5, 2.1, 1.45).normalize();

function createDemo(sheet, task, delay) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 40);
  const controls = new OrbitControls(camera, sheet);
  Object.assign(controls, { enableZoom: false, enablePan: false, enableDamping: true, minPolarAngle: 0.6, maxPolarAngle: 1.55 });
  sheet.style.touchAction = 'pan-y';    // vertical swipes still scroll the page on phones
  const roomy = task.view !== 'table';
  const grid = new THREE.GridHelper(roomy ? 4.8 : 2.4, roomy ? 48 : 24);
  grid.material = gridMat;
  scene.add(grid);

  const robot = gltf.scene.clone(true);
  scene.add(robot);
  const J = {};
  for (const [name, j] of Object.entries(demo.joints)) {
    const node = robot.getObjectByName(j.node);
    if (node) J[name] = { node, axis: new THREE.Vector3(...j.axis), base: node.quaternion.clone() };
  }
  const tmpQ = new THREE.Quaternion();
  const setJoint = (name, q) => { const j = J[name]; if (j) j.node.quaternion.copy(j.base).multiply(tmpQ.setFromAxisAngle(j.axis, q)); };
  for (const [k, v] of Object.entries({ Rotation_L: 1.57, Pitch_L: 3.3, Elbow_L: 3.0, Wrist_Pitch_L: 0.8 })) setJoint(k, v);
  const setPose = (q, j) => { q.forEach((x, i) => setJoint(VARS[i], x)); setJoint('Jaw_R', CLOSED + (OPEN - CLOSED) * j); };
  const world = robot.getObjectByName('world');          // the robot repo's ROS frame (z up)
  const jaw = robot.getObjectByName('Fixed_Jaw_2');
  const chassis = robot.getObjectByName('chassis');
  const headCam = robot.getObjectByName('head_camera_link');
  const GRASP = new THREE.Vector3(...demo.grasp);

  // ----- room -----
  const box = (sx, sy, sz, x, y, z, parent) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz));
    m.position.set(x, y, z);
    blueprint(m);
    parent.add(m);
  };
  const makeTable = (t) => {
    const g = new THREE.Group();
    g.position.set(t.c[0], t.c[1], 0);
    g.rotation.z = t.yaw;
    const hw = TB.w / 2, hd = TB.d / 2, tz = TB.z;
    box(TB.w, TB.d, TB.top, 0, 0, tz - TB.top / 2, g);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) box(TB.leg, TB.leg, tz - TB.top, sx * (hw - 0.015), sy * (hd - 0.015), (tz - TB.top) / 2, g);
    world.add(g);
  };
  makeTable(ROOM.tables[0]);
  if (roomy) {
    ROOM.tables.slice(1).forEach(makeTable);
    const t = 0.06, wh = ROOM.wall_h;
    box(t, my1 - my0 + 2 * t, wh, mx0 - t / 2, (my0 + my1) / 2, wh / 2, world);
    box(t, my1 - my0 + 2 * t, wh, mx1 + t / 2, (my0 + my1) / 2, wh / 2, world);
    box(mx1 - mx0, t, wh, (mx0 + mx1) / 2, my0 - t / 2, wh / 2, world);
    box(mx1 - mx0, t, wh, (mx0 + mx1) / 2, my1 + t / 2, wh / 2, world);
    for (const b of ROOM.boxes) box(b.s[0], b.s[1], b.h, b.c[0], b.c[1], b.h / 2, world);
  }

  // ----- base: drive the floating joint; wheels turn with the distance travelled -----
  const baseNode = robot.getObjectByName('J_joint_0');
  const base0 = { p: baseNode.position.clone(), q: baseNode.quaternion.clone() };
  const bpose = [0, 0, 0], wheel = { l: 0, r: 0 }, yawQ = new THREE.Quaternion();
  function setBase(x, y, a) {
    const ca = Math.cos(bpose[2]), sa = Math.sin(bpose[2]);
    const fwd = (x + Math.cos(a) * BASE.axle - bpose[0] - ca * BASE.axle) * ca + (y + Math.sin(a) * BASE.axle - bpose[1] - sa * BASE.axle) * sa;
    const da = Math.atan2(Math.sin(a - bpose[2]), Math.cos(a - bpose[2]));
    wheel.l += (fwd - BASE.wheel_y * da) / BASE.wheel_r;
    wheel.r += (fwd + BASE.wheel_y * da) / BASE.wheel_r;
    bpose[0] = x; bpose[1] = y; bpose[2] = a;
    baseNode.position.set(base0.p.x + x, base0.p.y + y, base0.p.z);
    baseNode.quaternion.copy(yawQ.setFromAxisAngle(Z, a)).multiply(base0.q);
    setJoint('left_wheel_joint', wheel.l);
    setJoint('right_wheel_joint', wheel.r);
  }

  // ----- occupancy map (mapping builds it ray by ray; fetch drives on a finished one) -----
  let map = null;
  if (task.map) {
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
    map = {
      mat, seen, free: 0, total, dirty: false,
      mark(i, v) {
        if (seen[i] === v || seen[i] === 2) return;
        if (!seen[i]) this.free++;
        seen[i] = v; img.data.set(v === 2 ? WALL : FREE, i * 4); this.dirty = true;
      },
      clear() { seen.fill(0); img.data.fill(0); this.free = 0; this.dirty = true; this.flush(); },
      flush() { if (this.dirty) { ctx.putImageData(img, 0, 0); tex.needsUpdate = true; this.dirty = false; } },
      complete() {   // a finished map: every free cell, obstacle outlines and the walls
        for (let r = 0; r < MH; r++) for (let c = 0; c < MW; c++) {
          const i = r * MW + c, edge = !r || !c || r === MH - 1 || c === MW - 1;
          if (!occ[i]) this.mark(i, edge ? 2 : 1);
          else if ([i - 1, i + 1, i - MW, i + MW].some((n) => n >= 0 && n < MW * MH && !occ[n])) this.mark(i, 2);
        }
        this.flush();
      },
    };
    if (task.map === 'keep' || reduce) map.complete();
  }
  const cp = new THREE.Vector3(), cf = new THREE.Vector3(), inv = new THREE.Matrix4();
  function scan() {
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

  // the depth camera's view: a faint pyramid from the head, while mapping
  if (task.head === 'scan') {
    const L = 0.9, w = L * Math.tan(FOV / 2), v = L * Math.tan(THREE.MathUtils.degToRad(29));
    const P = [[0, 0, 0], [L, w, v], [L, -w, v], [L, -w, -v], [L, w, -v]].map((p) => new THREE.Vector3(...p));
    const cone = new THREE.Group();
    cone.add(new THREE.Mesh(new THREE.BufferGeometry().setFromPoints([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1].map((i) => P[i])),
      new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false, clippingPlanes: [draft] })));
    cone.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints([0, 1, 0, 2, 0, 3, 0, 4, 1, 2, 2, 3, 3, 4, 4, 1].map((i) => P[i])),
      new THREE.LineBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.6, clippingPlanes: [draft] })));
    headCam.add(cone);
  }

  // the planned route (as Nav2 would draw it), ahead of each drive in the fetch demo
  const routeMat = new THREE.LineDashedMaterial({ color: ACCENT, dashSize: 0.05, gapSize: 0.035, transparent: true, opacity: 0, clippingPlanes: [draft] });
  const route = new THREE.Line(new THREE.BufferGeometry(), routeMat);
  world.add(route);

  // ----- blocks -----
  const props = {};
  for (const p of task.props) {
    const geo = new THREE.BoxGeometry(p.size, p.size, p.size);
    const mesh = new THREE.Mesh(geo, blockMat);
    mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), blockEdge));
    world.add(mesh);
    props[p.id] = { mesh, home: p };
  }
  const resetProps = () => {
    for (const { mesh, home } of Object.values(props)) {
      world.add(mesh);
      mesh.position.set(...home.pos);
      mesh.quaternion.setFromAxisAngle(Z, home.yaw);
    }
  };
  const awayFromHome = () => Object.values(props).some(({ mesh, home }) => mesh.position.distanceTo(new THREE.Vector3(...home.pos)) > 0.005);
  const settles = [], xa = new THREE.Vector3();
  function settle(mesh, at) {   // a released block settles flat on its target in a fifth of a second
    xa.set(1, 0, 0).applyQuaternion(mesh.quaternion);
    settles.push({ mesh, p0: mesh.position.clone(), q0: mesh.quaternion.clone(), p1: new THREE.Vector3(...at),
      q1: new THREE.Quaternion().setFromAxisAngle(Z, Math.atan2(xa.y, xa.x)), u: 0 });
  }

  // ----- the loop: the task's keys, then back to rest; the scene resets while the arm is folded -----
  const seq = [...task.keys, { pose: 'rest', jaw: 0, t: 2.2, end: true }];
  let cur = 0, fromQ = REST.slice(), fromJaw = 0, elapsed = -delay, held = null, routeOn = false;
  const fx = { props: 1, map: 1, route: 0 };
  let fxPropsOn = true, fxMapOn = true;
  function keyStart() {
    const k = seq[cur];
    if (k.drive && !seq[cur - 1]?.drive && task.map === 'keep') {
      const pts = [];
      for (let i = cur; seq[i]?.drive; i++) for (const [x, y, a] of PATHS[seq[i].drive]) pts.push(new THREE.Vector3(x + Math.cos(a) * BASE.axle, y + Math.sin(a) * BASE.axle, 0.012));
      route.geometry.dispose();
      route.geometry = new THREE.BufferGeometry().setFromPoints(pts);
      route.computeLineDistances();
      routeOn = true;
    }
    if (!k.drive) routeOn = false;
    if (k.end) { fxPropsOn = !awayFromHome(); if (task.map === 'build') fxMapOn = false; }
  }
  function step(dt) {
    const k = seq[cur];
    elapsed += dt;
    const u = ease(clamp(elapsed / k.t, 0, 1));
    const qb = qOf(k.pose);
    setPose(along(k.via ? [fromQ, ...k.via.map(qOf), qb] : [fromQ, qb], u), fromJaw + (k.jaw - fromJaw) * u);
    if (k.drive) setBase(...along(PATHS[k.drive], clamp(elapsed / k.t, 0, 1)));   // drive paths are sampled in time: play linearly
    if (elapsed < k.t) return;
    fromQ = qb.slice(); fromJaw = k.jaw; elapsed = 0;
    if (k.grab) { robot.updateMatrixWorld(true); held = props[k.grab]; jaw.attach(held.mesh); }
    if (k.drop && held) { world.attach(held.mesh); settle(held.mesh, k.at); held = null; }
    cur = (cur + 1) % seq.length;
    if (k.end) {   // new loop: blocks back home (they shrank away), a fresh map
      resetProps(); fxPropsOn = true;
      if (task.map === 'build') { map.clear(); fxMapOn = true; }
    }
    keyStart();
  }
  function effects(dt) {
    const toward = (v, on, rate) => clamp(v + (on ? dt : -dt) * rate, 0, 1);
    fx.props = toward(fx.props, fxPropsOn, 2.2);
    fx.route = toward(fx.route, routeOn, 2.5);
    for (const { mesh } of Object.values(props)) mesh.scale.setScalar(Math.max(0.001, ease(fx.props)));
    routeMat.opacity = 0.9 * fx.route;
    route.visible = fx.route > 0;
    if (map) { fx.map = toward(fx.map, fxMapOn, 1.5); map.mat.opacity = ease(fx.map); }
    if (task.map === 'build' && fxMapOn) scan();
    for (let i = settles.length - 1; i >= 0; i--) {
      const s = settles[i];
      s.u = Math.min(1, s.u + dt / 0.2);
      s.mesh.position.lerpVectors(s.p0, s.p1, ease(s.u));
      s.mesh.quaternion.slerpQuaternions(s.q0, s.q1, ease(s.u));
      if (s.u >= 1) settles.splice(i, 1);
    }
  }

  // ----- head: sweeps the depth camera while mapping; otherwise looks at the cursor or its gripper -----
  const pointer = new THREE.Vector2(), look = new THREE.Vector3(), hp = new THREE.Vector3(), mid = new THREE.Vector3();
  const ray = new THREE.Raycaster(), plane = new THREE.Plane();
  let lastPointer = -1e9, pan = 0, tilt = 0.4, scanT = 0;
  sheet.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const r = sheet.getBoundingClientRect();
    pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    lastPointer = performance.now();
  }, { passive: true });
  function headStep(dt) {
    const k = 1 - Math.exp(-dt * 4);
    let tp, tt;
    if (task.head === 'scan') {
      scanT += dt;
      tp = 0.7 * Math.sin(scanT * 0.8);
      tt = 0.32;
    } else {
      if (performance.now() - lastPointer < 2500) {
        // a plane halfway between the robot and the viewer, so the head turns toward the visitor's cursor
        ray.setFromCamera(pointer, camera);
        mid.copy(controls.target).lerp(camera.position, 0.5);
        plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(hp).negate(), mid);
        if (!ray.ray.intersectPlane(plane, look)) return;
      } else jaw.localToWorld(look.copy(GRASP));
      chassis.worldToLocal(look);                      // in the base's frame, wherever it has driven
      chassis.worldToLocal(headCam.getWorldPosition(hp));
      const d = look.sub(hp);
      tp = Math.atan2(-d.y, -d.x);                      // pan 0 faces the robot's forward (-x)
      tt = clamp(Math.atan2(-d.z, Math.hypot(d.x, d.y)), -0.7, 1.4);   // positive tilt looks down
    }
    pan += Math.atan2(Math.sin(tp - pan), Math.cos(tp - pan)) * k;
    tilt += (tt - tilt) * k;
    setJoint('head_pan_joint', clamp(pan, -2.4, 2.4));
    setJoint('head_tilt_joint', tilt);
  }

  // ----- camera: close on the table, the whole room, or trailing the robot -----
  const followP = new THREE.Vector3(), before = new THREE.Vector3(), spot = new THREE.Vector3();
  const robotSpot = (out) => chassis.getWorldPosition(out).setY(0.55);
  let grabbed = false;
  controls.addEventListener('start', () => { grabbed = true; });
  function view() {
    const fit = Math.max(1, 0.95 / camera.aspect) ** 0.85;     // narrow sheets need more room
    if (task.view === 'table') {
      const k = 1.3 * Math.max(1, 0.8 / camera.aspect) ** 0.6;   // the whole robot and table, with room for the caption
      return { pos: VIEW_TABLE.pos.clone().sub(VIEW_TABLE.target).multiplyScalar(k).add(VIEW_TABLE.target), target: VIEW_TABLE.target.clone() };
    }
    if (task.view === 'follow') return { pos: followP.clone().addScaledVector(ROOM_DIR, 4.6 * fit), target: followP.clone() };
    const target = new THREE.Vector3((mx0 + mx1) / 2, 0.15, -(my0 + my1) / 2);   // ROS (x, y, z) -> three (x, z, -y)
    return { pos: target.clone().addScaledVector(ROOM_DIR, 11.4 * fit), target };
  }
  function placeCamera() { const v = view(); camera.position.copy(v.pos); controls.target.copy(v.target); }
  function cameraStep(dt) {
    if (task.view !== 'follow') return;
    before.copy(followP);
    followP.lerp(robotSpot(spot), 1 - Math.exp(-dt * 2.5));
    if (grabbed) { const d = followP.clone().sub(before); camera.position.add(d); controls.target.add(d); }  // keep the visitor's angle
    else placeCamera();
  }

  // ----- status line under the sheet's title -----
  const status = sheet.querySelector('.status');
  let said = '';
  function say() {
    const k = seq[cur];
    let s;
    if (task.map === 'build') s = `${k.end ? 'Map done' : 'Mapping'} · ${Math.round((100 * map.free) / map.total)}% of the floor seen`;
    else if (k.end) s = 'Folding the arm';
    else if (k.drive) s = held ? 'Carrying it to the far table' : seq.slice(cur).some((x) => x.grab) ? 'Driving to the block' : 'Driving back';
    else if (k.grab) s = 'Grasping';
    else if (k.drop) s = 'Setting it down';
    else if (held) s = 'Carrying the block';
    else s = seq.slice(cur).some((x) => x.grab) ? 'Reaching for the block' : 'Folding the arm';
    if (s !== said && status) status.textContent = said = s;
  }

  // ----- start -----
  setPose(REST, 0);
  setBase(0, 0, 0);
  resetProps();
  robot.updateMatrixWorld(true);
  robotSpot(followP);
  if (freeze && POSES[freeze]) setPose(POSES[freeze], 0);
  else if (reduce) setPose(qOf(task.keys[0].pose), 1);
  keyStart();
  say();

  let tSay = 0;
  return {
    sheet, scene, camera, controls, task, visible: true, rect: null, moved: false, placeCamera, bpose, map, seq,
    get cur() { return cur; }, get held() { return held; },
    tick(dt) {
      step(dt); effects(dt); headStep(dt); cameraStep(dt);
      if ((tSay += dt) > 0.25) { tSay = 0; say(); }
    },
  };
}

const byId = Object.fromEntries(demo.tasks.map((t) => [t.id, t]));
const demos = sheets.map((s, i) => createDemo(s, byId[s.dataset.task], 2.3 + i * 0.5));

// ---------- layout: one canvas behind all sheets; each demo draws into its sheet's rectangle ----------
function layout() {
  renderer.setSize(el.clientWidth, el.clientHeight, false);
  for (const d of demos) {
    d.rect = { x: d.sheet.offsetLeft, y: d.sheet.offsetTop, w: d.sheet.offsetWidth, h: d.sheet.offsetHeight };
    d.camera.aspect = d.rect.w / d.rect.h;
    d.camera.updateProjectionMatrix();
    if (!d.moved) d.placeCamera();
  }
}
new ResizeObserver(layout).observe(el);
layout();
for (const d of demos) {
  d.controls.addEventListener('start', () => { d.moved = true; });
  new IntersectionObserver(([e]) => { d.visible = e.isIntersecting; }).observe(d.sheet);
}
function render() {
  const H = el.clientHeight;
  renderer.setScissorTest(false);
  renderer.clear();
  renderer.setScissorTest(true);
  for (const d of demos) {
    if (!d.visible || !d.rect) continue;
    const { x, y, w, h } = d.rect;
    renderer.setViewport(x, H - y - h, w, h);
    renderer.setScissor(x, H - y - h, w, h);
    d.controls.update();
    renderer.render(d.scene, d.camera);
  }
}
for (const d of demos) renderer.compile(d.scene, d.camera);

if (qs.has('debug')) window.__dbg = {
  THREE, demos, renderer,
  advance(sec) { for (let i = 0; i < sec * 60; i++) for (const d of demos) d.tick(1 / 60); render(); },
};

const clock = new THREE.Clock();
const t0 = performance.now();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (!demos.some((d) => d.visible)) return;
  if (draft.constant < 9) { const s = (performance.now() - t0) / 1000; draft.constant = s > 2 ? 9 : s * 0.8; }
  if (!reduce && !freeze) for (const d of demos) if (d.visible) d.tick(dt);
  render();
});
el.classList.add('ready');

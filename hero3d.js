// Three robot demos running at once, one per drawing sheet in the hero:
//   move (arm), map (base + depth camera), fetch (arm + base).
// Every demo has its own scene, robot copy and camera; they share one WebGL canvas behind the
// sheets, the robot's geometry and the materials. Tasks are plain data from tools/plan_tasks.py,
// checked frame by frame by tools/check_tasks.py.
import {
  THREE, reduce, ACCENT, draft, draftTick, demo, gridMat, Z, clamp, ease, POSES, REST, VARS, PATHS, BASE, qOf, along,
  mx0, mx1, my0, my1, ROOM, makeRobot, makeTable, buildRoom, makeBlock, makeMap, scan as scanMap, makeCone,
} from './sim.js?v=1';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const el = document.getElementById('hero-3d');
const sheets = [...el.querySelectorAll('.sheet')];
const qs = new URLSearchParams(location.search);
const freeze = qs.get('pose');

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.localClippingEnabled = true;
renderer.setScissorTest(true);
el.prepend(renderer.domElement);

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

  const R = makeRobot();
  const { robot, setJoint, setPose, setBase, bpose, world, jaw, chassis, headCam, GRASP } = R;
  scene.add(robot);
  if (roomy) buildRoom(world); else makeTable(world, ROOM.tables[0]);

  // ----- occupancy map (mapping builds it ray by ray; fetch drives on a finished one) -----
  let map = null;
  if (task.map) {
    map = makeMap(world);
    if (task.map === 'keep' || reduce) map.complete();
  }
  const scan = () => scanMap(map, headCam, world);
  if (task.head === 'scan') makeCone(headCam);

  // the planned route (as Nav2 would draw it), ahead of each drive in the fetch demo
  const routeMat = new THREE.LineDashedMaterial({ color: ACCENT, dashSize: 0.05, gapSize: 0.035, transparent: true, opacity: 0, clippingPlanes: [draft] });
  const route = new THREE.Line(new THREE.BufferGeometry(), routeMat);
  world.add(route);

  // ----- blocks -----
  const props = {};
  for (const p of task.props) {
    const mesh = makeBlock(p.size);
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

  // ----- a pin on the part this sheet is about: click it for a note, and from there the full details -----
  const PINS = {
    move: { label: 'Arm', at: (v) => jaw.localToWorld(v.copy(GRASP)), step: 0,
      text: 'I configured the arms’ motor drivers and LeRobot when I brought the robot up. Here the arm plays grasps solved offline from the robot’s URDF.' },
    map: { label: 'Depth camera', at: (v) => headCam.getWorldPosition(v), step: 1,
      text: 'A RealSense depth camera. On the real robot, RTAB-Map turns its depth images into a map like this one while tracking where the robot is.' },
    fetch: { label: 'Base', at: (v) => chassis.getWorldPosition(v), step: 2,
      text: 'The omniwheel base. On the real robot, Nav2 plans a path through the mapped free space, like this dashed route, and drives it.' },
  };
  const pinInfo = PINS[task.id];
  let pinStep = () => {};
  if (pinInfo) {
    const pin = document.createElement('button');
    pin.type = 'button'; pin.className = 'pin';
    pin.setAttribute('aria-expanded', 'false');
    pin.innerHTML = `<i aria-hidden="true"></i><span>${pinInfo.label}</span>`;
    const note = document.createElement('div');
    note.className = 'callout'; note.hidden = true;
    note.innerHTML = `<b>${pinInfo.label}</b><p>${pinInfo.text}</p><button type="button" class="xlink" data-more="xlerobot" data-step="${pinInfo.step}">How the robot works →</button>`;
    pin.setAttribute('aria-label', `${pinInfo.label}: what it is`);
    sheet.append(pin, note);
    for (const n of [pin, note]) n.addEventListener('pointerdown', (e) => e.stopPropagation());   // not a drag
    const toggle = (on) => { note.hidden = !on; pin.setAttribute('aria-expanded', on); sheet.classList.toggle('noted', on); };
    pin.addEventListener('click', () => toggle(note.hidden));
    sheet.addEventListener('pointerleave', () => toggle(false));
    const v = new THREE.Vector3();
    pinStep = () => {
      pinInfo.at(v).project(camera);
      const r = sheet.getBoundingClientRect();
      pin.style.transform = `translate(${((v.x + 1) / 2) * r.width}px, ${((1 - v.y) / 2) * r.height}px)`;
    };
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
    sheet, scene, camera, controls, task, visible: true, rect: null, moved: false, placeCamera, bpose, map, seq, pinStep: () => pinStep(),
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
    d.pinStep();
  }
}
for (const d of demos) renderer.compile(d.scene, d.camera);

if (qs.has('debug')) window.__dbg = {
  THREE, demos, renderer,
  advance(sec) { for (let i = 0; i < sec * 60; i++) for (const d of demos) d.tick(1 / 60); render(); },
};

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (!demos.some((d) => d.visible)) return;
  draftTick();
  if (!reduce && !freeze) for (const d of demos) if (d.visible) d.tick(dt);
  render();
});
el.classList.add('ready');

"""Plan the hero robot's tasks with IK on the real URDF and write them to assets/xlerobot-demo.json.

Each task is plain data: props (blocks) with home positions, and keyframes that name a pose,
a jaw opening (0 closed .. 1 open), a duration, and optional grab/drop events. The page just
plays them. Run tools/check_tasks.py afterwards; it fails on snaps and collisions.

    python tools/plan_tasks.py
"""
import json
import os
import numpy as np
import arm
import base

HERE = os.path.dirname(os.path.abspath(__file__))
DEMO = os.path.join(HERE, '..', 'assets', 'xlerobot-demo.json')

TABLE_Z = 0.70
BLOCK = 0.03
HOVER = 0.06           # height of the approach point above a pick or place (top layer is out of reach at 9 cm)
GRIP = 0.04            # jaw opening (0..1) that just touches a 30 mm block: holding it, not crushing it
REST_Q = [arm.REST[n] for n in arm.VARS]


def yaw_of(q):
    """Yaw of the jaws' closing axis: blocks sit square to the fingers at this angle."""
    x = arm.jaw_frame(q)[:3, :3] @ arm.CLOSE_AXIS
    return float(np.arctan2(x[1], x[0]))


def solve(target, q0, yaw=None, seed=0, starts=30):
    """Top-down grasp: grasp point on target, fingers pointing down, optional jaw yaw (mod 90 deg)."""
    target = np.asarray(target, float)
    rng = np.random.default_rng(seed)

    def cost(q):
        if not arm.in_limits(q):
            return 1e3
        M = arm.jaw_frame(q)
        g = (M @ arm.GRASP)[:3]
        tip = M[:3, :3] @ arm.TIP
        c = 100 * np.sum((g - target) ** 2) + 2.0 * (1 + tip[2])
        if yaw is not None:
            x = M[:3, :3] @ arm.CLOSE_AXIS
            c += 0.5 * np.sin(2 * (np.arctan2(x[1], x[0]) - yaw)) ** 2
        return c

    lo = np.array([arm.LIMITS[n][0] for n in arm.VARS])
    hi = np.array([arm.LIMITS[n][1] for n in arm.VARS])
    best = None
    for q in [np.array(q0, float)] + [rng.uniform(lo, hi) for _ in range(starts)]:
        c, s = cost(q), 0.3
        while s > 1e-4:
            improved = False
            for i in range(5):
                for d in (s, -s):
                    qq = q.copy()
                    qq[i] += d
                    cc = cost(qq)
                    if cc < c:
                        q, c, improved = qq, cc, True
            if not improved:
                s /= 2
        score = c + 0.0005 * np.sum((q - np.array(q0)) ** 2)  # stay near the last pose: smooth motion
        if best is None or score < best[0]:
            best = (score, q)
    q = best[1]
    err = np.linalg.norm(arm.grasp_point(q) - target)
    tip = arm.jaw_frame(q)[:3, :3] @ arm.TIP
    return [round(float(v), 4) for v in q], err, float(tip[2])


POSES = {}
CACHE_PATH = os.path.join(HERE, '.ik_cache.json')
CACHE = json.load(open(CACHE_PATH)) if os.path.exists(CACHE_PATH) else {}


def pose(name, target, q0, yaw, starts=30):
    ck = f'{name}|{np.round(target, 4).tolist()}|{round(float(yaw), 3)}|{np.round(q0, 2).tolist()}|{arm.GRASP.tolist()}'
    if ck in CACHE:
        q, err, tz = CACHE[ck]
    else:
        q, err, tz = solve(target, q0, yaw, starts=starts)
        CACHE[ck] = [q, err, tz]
    POSES[name] = q
    print(f'  {name:16s} err {err * 1000:5.1f} mm  tilt {np.degrees(np.arccos(min(1, -tz))):4.1f} deg  yaw {np.degrees(yaw_of(q)):6.1f}')
    if err > 0.002:
        raise SystemExit(f'{name}: IK error {err * 1000:.1f} mm, target unreachable?')
    if np.degrees(np.arccos(min(1, -tz))) > 2:
        raise SystemExit(f'{name}: fingers tilted {np.degrees(np.arccos(min(1, -tz))):.1f} deg from vertical')
    return q


VIA = 4   # in-between poses per straight move, so joint interpolation can't bow the path sideways


def straight(name, a, b, qa, yaw):
    """Poses along the straight line a -> b (excluding a, including b's name last)."""
    names, q = [], qa
    for i in range(1, VIA + 1):
        n = name if i == VIA else f'{name}~{i}'
        q = pose(n, a + (b - a) * i / VIA, q, yaw, starts=0 if i < VIA else 30)
        names.append(n)
    return names, q


def pick(prefix, block, src, q, yaw, first=1.6):
    """Keys to pick `block` (centre at src, base frame) and lift it. Vertical moves go straight via in-between poses."""
    up = np.array([0, 0, HOVER])
    over, at = f'{prefix}.over_src', f'{prefix}.at_src'
    q = pose(over, src + up, q, yaw)
    down, q = straight(at, src + up, src, q, yaw)
    lift, _ = straight(over + '^', src, src + up, q, yaw)
    keys = [
        {'pose': over, 'jaw': 1, 't': first},
        {'pose': down[-1], 'via': down[:-1], 'jaw': 1, 't': 1.0},
        {'pose': down[-1], 'jaw': GRIP, 't': 0.45, 'grab': block},
        {'pose': lift[-1], 'via': lift[:-1], 'jaw': GRIP, 't': 0.8},
    ]
    return keys, POSES[lift[-1]]


def place(prefix, block, dst, q, yaw, dock=base.DOCK_A):
    """Keys to carry the held block over dst (base frame), set it down and lift clear."""
    up = np.array([0, 0, HOVER])
    over, at = f'{prefix}.over_dst', f'{prefix}.at_dst'
    q = pose(over, dst + up, q, yaw)
    down, q = straight(at, dst + up, dst, q, yaw)
    lift, _ = straight(over + '^', dst, dst + up, q, yaw)
    world = base.to_world(dock, dst)
    keys = [
        {'pose': over, 'jaw': GRIP, 't': 1.5},
        {'pose': down[-1], 'via': down[:-1], 'jaw': GRIP, 't': 1.0},
        {'pose': down[-1], 'jaw': 1, 't': 0.45, 'drop': block, 'at': [round(float(v), 4) for v in world]},
        {'pose': lift[-1], 'via': lift[:-1], 'jaw': 1, 't': 0.8},
    ]
    return keys, POSES[lift[-1]]


def pick_place(prefix, block, src, dst, q, yaw, first=1.6):
    k1, q = pick(prefix, block, src, q, yaw, first)
    k2, q = place(prefix, block, dst, q, yaw)
    return k1 + k2, q


PATHS = {}


class Drive:
    """Builds drive keys leg by leg; the arm holds `arm_pose` (and the jaw) while the base moves."""

    def __init__(self, name, start):
        self.name, self.pose, self.keys, self.n = name, start, [], 0

    def _add(self, path, t, end, arm_pose, jaw):
        pid = f'{self.name}.{self.n}'
        self.n += 1
        PATHS[pid] = path
        self.keys.append({'pose': arm_pose, 'jaw': jaw, 't': t, 'drive': pid})
        self.pose = end

    def turn_to(self, point, arm_pose, jaw=0, reverse=False):
        yaw = base.start_yaw_for(self.pose, point, reverse)
        if abs(base._wrap(yaw - self.pose[2])) > 0.02:
            self._add(*base.turn(self.pose, yaw), arm_pose, jaw)

    def turn_yaw(self, yaw, arm_pose, jaw=0):
        if abs(base._wrap(yaw - self.pose[2])) > 0.02:
            self._add(*base.turn(self.pose, yaw), arm_pose, jaw)

    def line(self, to_axle, arm_pose, jaw=0, reverse=False):
        if not reverse:
            self.turn_to(to_axle, arm_pose, jaw)
        self._add(*base.line(self.pose, to_axle, reverse), arm_pose, jaw)

    def curve(self, points, arm_pose, jaw=0):
        self.turn_to(points[0], arm_pose, jaw)
        self._add(*base.curve(self.pose, points), arm_pose, jaw)

    def home(self, arm_pose, jaw=0):
        """Finish facing table A, driving the last stretch straight in."""
        self.turn_to((0.35, 0.0), arm_pose, jaw)
        self._add(*base.line(self.pose, (0.35, 0.0)), arm_pose, jaw)
        self.turn_yaw(0.0, arm_pose, jaw)
        self._add(*base.line(self.pose, base.axle_of(base.DOCK_A)), arm_pose, jaw)


def c(x, y, layer=0):
    return np.array([x, y, TABLE_Z + BLOCK / 2 + layer * BLOCK])


tasks = []
A, B = c(-0.31, 0.24), c(-0.31, 0.05)          # pick and place spots, in the base frame when docked
YAW = yaw_of(solve(A, REST_Q, starts=0)[0]) if 'YAW' not in CACHE else CACHE['YAW']
CACHE['YAW'] = YAW


def block(pid, pos, yaw_pose):
    return {'id': pid, 'size': BLOCK, 'pos': [round(float(v), 4) for v in pos], 'yaw': round(yaw_of(POSES[yaw_pose]), 4)}


# --- 1. Move a block across the table and back -----------------------------------------------------
print('move')
k1, q = pick_place('move.ab', 'm1', A, B, REST_Q, YAW, first=2.6)
k2, q = pick_place('move.ba', 'm1', B, A, q, YAW)
tasks.append({'id': 'move', 'label': 'moving a block across the table and back', 'view': 'table', 'head': 'look',
              'props': [block('m1', A, 'move.ab.at_src')], 'keys': k1 + k2})

# --- 2. Map the room: drive a loop while the depth camera sweeps; the page builds the grid live -------
print('map')
d = Drive('map', base.DOCK_A)
d.line((0.35, 0.0), 'rest', reverse=True)
d.curve([(0.85, -0.45), (0.3, -1.1), (-0.6, -0.85), (-1.15, -0.2), (-0.95, 0.5), (-0.45, 1.15),
         (0.05, 0.8), (0.55, 0.35), (1.05, 0.6), (0.75, 0.12), (0.45, 0.0)], 'rest')
d.home('rest')
tasks.append({'id': 'map', 'label': 'driving around a room and mapping it with its depth camera', 'view': 'room',
              'head': 'scan', 'map': 'build', 'props': [], 'keys': d.keys})

# --- 3. Fetch: pick a block at table A, drive across the mapped room, place it on table B -------------
print('fetch')
keys, q = pick('fetch', 'f1', A, REST_Q, YAW, first=2.6)
carry = 'fetch.over_src^'
d = Drive('fetch', base.DOCK_A)
d.line((0.3, 0.0), carry, GRIP, reverse=True)
d.curve([(0.45, -0.55), (0.7, -1.0), (base.axle_of(base.DOCK_B)[0], -1.0)], carry, GRIP)
keys += d.keys
k, q = place('fetch', 'f1', B, q, YAW, dock=base.DOCK_B)
keys += k + [{'pose': 'rest', 'jaw': 0, 't': 2.4}]
d = Drive('fetch.back', base.DOCK_B)
d.line((0.7, -1.0), 'rest', reverse=True)
d.curve([(0.5, -0.5)], 'rest')
d.home('rest')
keys += d.keys
tasks.append({'id': 'fetch', 'label': 'picking up a block, driving across the mapped room and setting it on another table',
              'view': 'follow', 'head': 'look', 'map': 'keep', 'props': [block('f1', A, 'fetch.at_src')], 'keys': keys})

for i, t in enumerate(tasks):
    t['sheet'] = f'{i + 1} / {len(tasks)}'

demo = json.load(open(DEMO))
for old in ('poses', 'A', 'B', 'cube', 'coffee', 'grasp', 'rest', 'vars'):
    demo.pop(old, None)
demo.update({
    'vars': arm.VARS, 'rest': REST_Q, 'poses': POSES, 'tasks': tasks, 'table_z': TABLE_Z,
    'grasp': arm.GRASP[:3].tolist(), 'jaw_open': arm.JAW_OPEN, 'jaw_closed': arm.JAW_CLOSED,
    'paths': PATHS, 'room': base.ROOM, 'table': base.TABLE,
    'base': {'axle': base.AXLE, 'wheel_r': base.WHEEL_R, 'wheel_y': base.WHEEL_Y},
    # for the playground: joint limits (arm sliders and in-browser IK) and where the pick and place work from
    'limits': {n: list(arm.LIMITS[n]) for n in arm.VARS + ['Jaw_R']},
    'docks': {'A': list(base.DOCK_A), 'B': list(base.DOCK_B)},
})
json.dump(CACHE, open(CACHE_PATH, 'w'))
json.dump(demo, open(DEMO, 'w'))
print(f'wrote {len(tasks)} tasks, {len(POSES)} poses, {len(PATHS)} drive legs -> {os.path.relpath(DEMO)}')
for t in tasks:
    print(f"  {t['id']:6s} {sum(k['t'] for k in t['keys']):5.1f} s")

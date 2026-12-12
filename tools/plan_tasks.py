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


def pose(name, target, q0, yaw, starts=30):
    q, err, tz = solve(target, q0, yaw, starts=starts)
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


def pick_place(prefix, block, src, dst, q, yaw, first=1.6):
    """Keyframes to pick `block` at src (block centre) and set it down at dst. Returns keys, last q.

    Vertical moves go through in-between poses (`via`), so the fingers travel straight down/up.
    """
    up = np.array([0, 0, HOVER])
    n = {k: f'{prefix}.{k}' for k in ('over_src', 'at_src', 'over_dst', 'at_dst')}
    q = pose(n['over_src'], src + up, q, yaw)
    down_src, q = straight(n['at_src'], src + up, src, q, yaw)
    up_src, _ = straight(n['over_src'] + '^', src, src + up, q, yaw)
    q = pose(n['over_dst'], dst + up, POSES[up_src[-1]], yaw)
    down_dst, q = straight(n['at_dst'], dst + up, dst, q, yaw)
    up_dst, _ = straight(n['over_dst'] + '^', dst, dst + up, q, yaw)
    keys = [
        {'pose': n['over_src'], 'jaw': 1, 't': first},
        {'pose': down_src[-1], 'via': down_src[:-1], 'jaw': 1, 't': 1.0},
        {'pose': down_src[-1], 'jaw': GRIP, 't': 0.45, 'grab': block},
        {'pose': up_src[-1], 'via': up_src[:-1], 'jaw': GRIP, 't': 0.8},
        {'pose': n['over_dst'], 'jaw': GRIP, 't': 1.5},
        {'pose': down_dst[-1], 'via': down_dst[:-1], 'jaw': GRIP, 't': 1.0},
        {'pose': down_dst[-1], 'jaw': 1, 't': 0.45, 'drop': block, 'at': [round(float(v), 4) for v in dst]},
        {'pose': up_dst[-1], 'via': up_dst[:-1], 'jaw': 1, 't': 0.8},
    ]
    return keys, q


def c(x, y, layer=0):
    return np.array([x, y, TABLE_Z + BLOCK / 2 + layer * BLOCK])


tasks = []

# --- Task: stack three blocks --------------------------------------------------------------
print('stack')
q = REST_Q
STACK = (-0.31, 0.05)
yaw = yaw_of(solve(c(*STACK), REST_Q)[0])          # the natural jaw yaw over the stack spot
sources = {'s1': c(-0.31, 0.30), 's2': c(-0.31, 0.22), 's3': c(-0.31, 0.14)}
keys = []
for layer, b in enumerate(['s1', 's2', 's3']):
    k, q = pick_place(f'stack{layer}', b, sources[b], c(*STACK, layer), q, yaw, first=2.6 if layer == 0 else 1.6)
    keys += k
props = [{'id': b, 'size': BLOCK, 'pos': [round(float(v), 4) for v in p], 'yaw': round(yaw_of(POSES[f'stack{i}.at_src']), 4)}
         for i, (b, p) in enumerate(sources.items())]
tasks.append({'id': 'stack', 'label': 'stacking three blocks', 'props': props, 'keys': keys})

# --- Task: move a block across and back ------------------------------------------------------
print('move')
q = REST_Q
A, B = c(-0.31, 0.24), c(-0.31, 0.05)
yaw = yaw_of(solve(A, REST_Q)[0])
k1, q = pick_place('move.ab', 'm1', A, B, q, yaw, first=2.6)
k2, q = pick_place('move.ba', 'm1', B, A, q, yaw)
tasks.append({'id': 'move', 'label': 'moving a block across the table and back',
              'props': [{'id': 'm1', 'size': BLOCK, 'pos': [round(float(v), 4) for v in A], 'yaw': round(yaw_of(POSES['move.ab.at_src']), 4)}],
              'keys': k1 + k2})

for i, t in enumerate(tasks):
    t['sheet'] = f'{i + 1} / {len(tasks)}'

demo = json.load(open(DEMO))
for old in ('poses', 'A', 'B', 'cube', 'coffee', 'grasp', 'rest', 'vars'):
    demo.pop(old, None)
demo.update({
    'vars': arm.VARS, 'rest': REST_Q, 'poses': POSES, 'tasks': tasks, 'table_z': TABLE_Z,
    'grasp': arm.GRASP[:3].tolist(), 'jaw_open': arm.JAW_OPEN, 'jaw_closed': arm.JAW_CLOSED,
})
json.dump(demo, open(DEMO, 'w'))
print(f'wrote {len(tasks)} tasks, {len(POSES)} poses -> {os.path.relpath(DEMO)}')

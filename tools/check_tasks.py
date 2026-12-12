"""Replay the hero robot's tasks exactly as the page plays them, at 60 fps, and fail on visible bugs.

Checks, per frame:
  * snaps: a joint or the base jumping in one frame (and peak joint speed)
  * any part of the robot (body, arm, fingers) inside a wall, furniture, a table, or a resting block;
    while driving, the body must also keep DRIVE_CLEAR from obstacles
  * a carried block inside an obstacle or another block
  * grabs that don't line up with the block, and drops away from the landing spot

    python tools/check_tasks.py        # exit code 1 if anything fails
"""
import json
import os
import sys
import numpy as np
import arm
import base
from kin import fk, link_verts, R

HERE = os.path.dirname(os.path.abspath(__file__))
demo = json.load(open(os.path.join(HERE, '..', 'assets', 'xlerobot-demo.json')))
POSES, PATHS = demo['poses'], demo['paths']
REST = np.array(demo['rest'])
FPS, SNAP, TOL = 60, 0.1, 0.001            # 0.1 rad in a frame is a snap; 1 mm contact tolerance
BASE_SNAP = 0.02                           # 2 cm of base travel in one frame is a jump
DRIVE_CLEAR = 0.03                         # clearance from obstacles while driving
BOXES = np.array(base.obstacle_boxes(demo['room']))

# right-arm links move with the arm; every other link is fixed to the base
ARM_LINKS = set(arm.links(REST).keys())
LINKS = {}
for l in ARM_LINKS:
    v = link_verts(l)
    if v is not None and len(v):
        LINKS[l] = v[::3]
_W = fk(arm.REST)
_body = []
for l in R.findall('link'):
    n = l.get('name')
    if n in ARM_LINKS or 'wheel' in n:
        continue
    v = link_verts(n)
    if v is not None and len(v):
        _body.append((_W(n) @ np.c_[v, np.ones(len(v))].T).T[:, :3])
BODY = np.vstack(_body)
BODY = BODY[np.random.default_rng(0).choice(len(BODY), min(4000, len(BODY)), replace=False)]


def along(path, u):
    """Piecewise-linear interpolation through a list of vectors, u in 0..1 (same as the page)."""
    m = len(path) - 1
    s = min(u * m, m - 1e-9)
    i = int(s)
    return path[i] + (path[i + 1] - path[i]) * (s - i)


def ease(x):
    return 4 * x ** 3 if x < 0.5 else 1 - (-2 * x + 2) ** 3 / 2


def pose_T(p):
    x, y, a = p
    M = np.eye(4)
    M[:2, :2] = [[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]]
    M[:2, 3] = x, y
    return M


def box_T(pos, yaw):
    M = pose_T((pos[0], pos[1], yaw))
    M[2, 3] = pos[2]
    return M


def apply(M, pts):
    return pts @ M[:3, :3].T + M[:3, 3]


def depth_in_box(pts, M, size):
    """Deepest penetration (m) of points into an oriented cube, 0 if none."""
    loc = apply(np.linalg.inv(M), pts)
    d = size / 2 - np.abs(loc)
    inside = np.all(d > 0, axis=1)
    return float(d[inside].min(axis=1).max()) if inside.any() else 0.0


def depth_in_obstacles(pts, grow=0.0):
    """Deepest penetration of points into any obstacle box (grown sideways by `grow`)."""
    x, y, z = pts[:, 0:1], pts[:, 1:2], pts[:, 2:3]
    b = BOXES
    d = np.minimum.reduce([x - (b[:, 0] - grow), (b[:, 1] + grow) - x, y - (b[:, 2] - grow),
                           (b[:, 3] + grow) - y, z - b[:, 4], b[:, 5] - z])
    return float(d.max()) if d.size and d.max() > 0 else 0.0


def corners(M, size):
    h = size / 2
    g = np.array([[x, y, z] for x in (-h, 0, h) for y in (-h, 0, h) for z in (-h, 0, h)])
    return apply(M, g)


fails, warns = [], []


def fail(msg):
    if len(fails) < 40:
        fails.append(msg)


q_prev, j_prev, b_prev = REST.copy(), 0.0, np.zeros(3)
peak = 0.0
clock = 0.0
for task in demo['tasks']:
    props = {p['id']: dict(M=box_T(p['pos'], p['yaw']), size=p['size']) for p in task['props']}
    held, rel = None, None
    keys = task['keys'] + [{'pose': 'rest', 'jaw': 0, 't': 2.2}]
    for key in keys:
        qb = REST if key['pose'] == 'rest' else np.array(POSES[key['pose']])
        jb = key['jaw']
        n = max(1, int(round(key['t'] * FPS)))
        path = [q_prev] + [np.array(POSES[v]) for v in key.get('via', [])] + [qb]
        bpath = [np.array(p) for p in PATHS[key['drive']]] if 'drive' in key else None
        if bpath is not None:
            gap = np.abs(base._wrap(bpath[0] - b_prev)).max()      # yaw compared modulo 2 pi
            if gap > 1e-3:
                fail(f'{task["id"]} {key["drive"]}: path starts {gap:.3f} away from the base')
            bpath = [p - np.array([0, 0, p0]) for p, p0 in zip(bpath, [bpath[0][2] - b_prev[2] - base._wrap(bpath[0][2] - b_prev[2])] * len(bpath))]
        last_q, last_b = q_prev.copy(), b_prev.copy()
        label = key.get('drive', key['pose'])
        for f in range(1, n + 1):
            u = ease(f / n)
            q = along(path, u)
            bp = along(bpath, f / n) if bpath is not None else b_prev
            j = j_prev + (jb - j_prev) * u
            step = np.abs(q - last_q).max()
            peak = max(peak, step * FPS)
            t_now = f'{task["id"]} {label} t={clock + f / FPS:.2f}s'
            if step > SNAP:
                fail(f'{t_now}: snap {step:.2f} rad in one frame')
            if np.hypot(*(bp[:2] - last_b[:2])) > BASE_SNAP or abs(bp[2] - last_b[2]) > SNAP:
                fail(f'{t_now}: base jumps in one frame')
            last_q, last_b = q, bp
            Bw = pose_T(bp)
            L = arm.links(q, arm.JAW_CLOSED + (arm.JAW_OPEN - arm.JAW_CLOSED) * j)
            pts = {l: apply(Bw @ L[l], v) for l, v in LINKS.items()}
            pts['body'] = apply(Bw, BODY)
            grow = DRIVE_CLEAR if bpath is not None else 0.0
            for l, p in pts.items():
                d = depth_in_obstacles(p, grow if l == 'body' else 0.0)
                if d > TOL:
                    fail(f'{t_now}: {l} {d * 1000:.1f} mm into an obstacle' + (' (incl. clearance)' if grow and l == 'body' else ''))
                for pid, pr in props.items():
                    if pid == held:
                        continue
                    d = depth_in_box(p, pr['M'], pr['size'])
                    if d > TOL:
                        fail(f'{t_now}: {l} {d * 1000:.1f} mm into block {pid}')
            if held:
                props[held]['M'] = Bw @ L['Fixed_Jaw_2'] @ rel
                cs = corners(props[held]['M'], props[held]['size'])
                d = depth_in_obstacles(cs)
                if d > TOL:
                    fail(f'{t_now}: carried {held} {d * 1000:.1f} mm into an obstacle')
                for pid, pr in props.items():
                    if pid != held:
                        d = depth_in_box(cs, pr['M'], pr['size'])
                        if d > TOL:
                            fail(f'{t_now}: carried {held} {d * 1000:.1f} mm into {pid}')
        clock += n / FPS
        q_prev, j_prev = qb.copy(), jb
        if bpath is not None:
            b_prev = bpath[-1].copy()
        Bw = pose_T(b_prev)
        if 'grab' in key:
            held = key['grab']
            Mj = Bw @ arm.links(q_prev)['Fixed_Jaw_2']
            off = np.linalg.norm((Mj @ arm.GRASP)[:3] - props[held]['M'][:3, 3])
            if off > 0.002:
                fail(f'{task["id"]}: grab {held} is {off * 1000:.1f} mm off the block centre')
            rel = np.linalg.inv(Mj) @ props[held]['M']
        if 'drop' in key:
            M = props[held]['M']
            off = np.linalg.norm(M[:3, 3] - np.array(key['at']))
            tilt = np.degrees(np.arccos(np.clip(M[2, 2], -1, 1)))
            if off > 0.002 or tilt > 3:
                fail(f'{task["id"]}: drop {held} lands {off * 1000:.1f} mm off target, tilted {tilt:.1f} deg (would snap)')
            props[held]['M'] = box_T(key['at'], np.arctan2(M[1, 0], M[0, 0]))   # the page settles it flat here
            held = None
    if np.abs(base._wrap(b_prev)).max() > 1e-3:
        fail(f'{task["id"]}: ends with the base away from home {np.round(b_prev, 3).tolist()}')
    print(f'{task["id"]:6s} {"ok" if not fails else "checked"} through t={clock:.1f}s')

if peak > 3.0:
    warns.append(f'peak joint speed {peak:.2f} rad/s (fast; consider longer keyframes)')
print(f'loop {clock:.1f} s, peak joint speed {peak:.2f} rad/s')
for w in warns:
    print('WARN', w)
for f_ in fails:
    print('FAIL', f_)
sys.exit(1 if fails else 0)

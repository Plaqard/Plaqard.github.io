"""Replay the hero robot's tasks exactly as the page plays them, at 60 fps, and fail on visible bugs.

Checks, per frame:
  * snaps: a joint moving more than SNAP rad in one frame (and peak joint speed)
  * arm links (fingers, wrist, forearm) inside the table or a resting block
  * a carried block inside the table or another block
  * grabs that don't line up with the block, and drops away from the landing spot

    python tools/check_tasks.py        # exit code 1 if anything fails
"""
import json
import os
import sys
import numpy as np
import arm
from kin import link_verts

HERE = os.path.dirname(os.path.abspath(__file__))
demo = json.load(open(os.path.join(HERE, '..', 'assets', 'xlerobot-demo.json')))
POSES, TZ = demo['poses'], demo['table_z']
REST = np.array(demo['rest'])
FPS, SNAP, TOL = 60, 0.1, 0.001            # 0.1 rad in a frame is a snap; 1 mm contact tolerance
TABLE = (-0.46, -0.20, -0.065, 0.355)      # table top x/y extent (matches hero3d.js)
LINKS = {l: link_verts(l)[::3] for l in ('Fixed_Jaw_2', 'Moving_Jaw_2', 'Wrist_Pitch_Roll_2', 'Lower_Arm_2')}


def along(path, u):
    """Piecewise-linear interpolation through a list of joint vectors, u in 0..1 (same as the page)."""
    m = len(path) - 1
    s = min(u * m, m - 1e-9)
    i = int(s)
    return path[i] + (path[i + 1] - path[i]) * (s - i)


def ease(x):
    return 4 * x ** 3 if x < 0.5 else 1 - (-2 * x + 2) ** 3 / 2


def box_T(pos, yaw):
    c, s = np.cos(yaw), np.sin(yaw)
    M = np.eye(4)
    M[:3, :3] = [[c, -s, 0], [s, c, 0], [0, 0, 1]]
    M[:3, 3] = pos
    return M


def depth_in_box(pts, M, size):
    """Deepest penetration (m) of points into an oriented cube, 0 if none."""
    loc = (np.linalg.inv(M) @ np.c_[pts, np.ones(len(pts))].T).T[:, :3]
    d = size / 2 - np.abs(loc)
    inside = np.all(d > 0, axis=1)
    return float(d[inside].min(axis=1).max()) if inside.any() else 0.0


def corners(M, size):
    h = size / 2
    g = np.array([[x, y, z, 1] for x in (-h, 0, h) for y in (-h, 0, h) for z in (-h, 0, h)])
    return (M @ g.T).T[:, :3]


def below_table(pts):
    x0, x1, y0, y1 = TABLE
    m = (pts[:, 0] > x0) & (pts[:, 0] < x1) & (pts[:, 1] > y0) & (pts[:, 1] < y1) & (pts[:, 2] < TZ - TOL)
    return float((TZ - pts[m, 2]).max()) if m.any() else 0.0


fails, warns = [], []


def fail(msg):
    if len(fails) < 40:
        fails.append(msg)


# the page's sequence: every task's keys, then back to rest (where props swap), looping
seq = []
for t in demo['tasks']:
    seq += [(t, k) for k in t['keys']] + [(t, {'pose': 'rest', 'jaw': 0, 't': 2.2})]
q_prev, j_prev = REST.copy(), 0.0
peak = 0.0
clock = 0.0
for ti, task in enumerate(demo['tasks']):
    props = {p['id']: dict(M=box_T(p['pos'], p['yaw']), size=p['size']) for p in task['props']}
    held, rel = None, None
    for (t, key) in [s for s in seq if s[0] is task]:
        qb = REST if key['pose'] == 'rest' else np.array(POSES[key['pose']])
        jb = key['jaw']
        n = max(1, int(round(key['t'] * FPS)))
        last = q_prev.copy()
        path = [q_prev] + [np.array(POSES[v]) for v in key.get('via', [])] + [qb]
        for f in range(1, n + 1):
            u = ease(f / n)
            q = along(path, u)
            j = j_prev + (jb - j_prev) * u
            step = np.abs(q - last).max()
            peak = max(peak, step * FPS)
            if step > SNAP:
                fail(f'{task["id"]} {key["pose"]} t={clock + f / FPS:.2f}s: snap {step:.2f} rad in one frame')
            last = q
            L = arm.links(q, arm.JAW_CLOSED + (arm.JAW_OPEN - arm.JAW_CLOSED) * j)
            pts = {l: (L[l] @ np.c_[v, np.ones(len(v))].T).T[:, :3] for l, v in LINKS.items()}
            for l, p in pts.items():
                d = below_table(p)
                if d > TOL:
                    fail(f'{task["id"]} {key["pose"]} t={clock + f / FPS:.2f}s: {l} {d * 1000:.1f} mm into the table')
                for pid, pr in props.items():
                    if pid == held:
                        continue
                    d = depth_in_box(p, pr['M'], pr['size'])
                    if d > TOL:
                        fail(f'{task["id"]} {key["pose"]} t={clock + f / FPS:.2f}s: {l} {d * 1000:.1f} mm into block {pid}')
            if held:
                props[held]['M'] = L['Fixed_Jaw_2'] @ rel
                cs = corners(props[held]['M'], props[held]['size'])
                d = below_table(cs)
                if d > TOL:
                    fail(f'{task["id"]} t={clock + f / FPS:.2f}s: carried {held} {d * 1000:.1f} mm into the table')
                for pid, pr in props.items():
                    if pid != held:
                        d = depth_in_box(cs, pr['M'], pr['size'])
                        if d > TOL:
                            fail(f'{task["id"]} t={clock + f / FPS:.2f}s: carried {held} {d * 1000:.1f} mm into {pid}')
        clock += n / FPS
        q_prev, j_prev = qb.copy(), jb
        if 'grab' in key:
            held = key['grab']
            Mj = arm.links(q_prev)['Fixed_Jaw_2']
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
            yaw = np.arctan2(M[1, 0], M[0, 0])
            props[held]['M'] = box_T(key['at'], yaw)     # the page settles it flat here
            held = None
    print(f'{task["id"]:6s} ok through t={clock:.1f}s' if not fails else f'{task["id"]:6s} checked')

if peak > 3.0:
    warns.append(f'peak joint speed {peak:.2f} rad/s (fast; consider longer keyframes)')
print(f'loop {clock:.1f} s, peak joint speed {peak:.2f} rad/s')
for w in warns:
    print('WARN', w)
for f_ in fails:
    print('FAIL', f_)
sys.exit(1 if fails else 0)

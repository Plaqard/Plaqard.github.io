"""The room, and drive paths for the XLeRobot's two-wheel base.

Frames: everything is in the robot repo's ROS frame (x, y on the floor, z up). The robot's base
origin sits at (0, 0) at home with yaw 0, facing -x. The wheels' axle is 15 cm ahead of the origin,
and the base turns about the axle midpoint (differential drive), so paths are planned for the axle
and converted to base-origin poses for the page.
"""
import numpy as np

AXLE = -0.15            # axle midpoint, base frame x
WHEEL_R = 0.06
WHEEL_Y = 0.225         # wheels at y = +-0.225
SPEED = 0.4             # m/s cruise
TURN = 1.0              # rad/s turning in place
RAMP = 0.6              # s to reach cruise speed (and to stop)
FPS = 15                # path samples per second

TABLE = dict(w=0.26, d=0.42, z=0.70, top=0.025, leg=0.02)
DOCK_A = (0.0, 0.0, 0.0)            # base pose at table A (home)
DOCK_B = (1.0, -1.0, np.pi)         # base pose at table B
TABLE_REL = (-0.33, 0.145)          # table centre in the base frame when docked


def to_world(pose, p):
    """Base-frame point (x, y[, z]) -> world, for a base pose (x, y, yaw)."""
    x, y, a = pose
    c, s = np.cos(a), np.sin(a)
    out = [x + c * p[0] - s * p[1], y + s * p[0] + c * p[1]]
    return np.array(out + list(p[2:]))


def table_at(dock):
    cx, cy = to_world(dock, TABLE_REL)
    return {'c': [round(float(cx), 4), round(float(cy), 4)], 'yaw': round(float(dock[2]), 4)}


# Room: inner wall faces at these bounds; walls are low (cut away) so the camera sees in.
BOUNDS = (-2.0, 1.8, -1.8, 1.8)
WALL_T, WALL_H = 0.06, 0.32
ROOM = {
    'bounds': BOUNDS,
    'wall_h': WALL_H,
    'tables': [table_at(DOCK_A), table_at(DOCK_B)],
    # free-standing furniture and a partition, as boxes: centre, size (x, y), height
    'boxes': [
        {'c': [-1.55, 1.25], 's': [0.5, 0.7], 'h': 0.9, 'name': 'cabinet'},
        {'c': [-1.5, -1.33], 's': [0.8, 0.45], 'h': 0.42, 'name': 'bench'},
        {'c': [0.5, 1.4], 's': [WALL_T, 0.8], 'h': WALL_H, 'name': 'partition'},
    ],
}


def obstacle_boxes(room=ROOM):
    """Every obstacle as an axis-aligned box (x0, x1, y0, y1, z0, z1): walls, furniture, table tops and legs."""
    x0, x1, y0, y1 = room['bounds']
    t, h = WALL_T, room['wall_h']
    out = [(x0 - t, x0, y0 - t, y1 + t, 0, h), (x1, x1 + t, y0 - t, y1 + t, 0, h),
           (x0 - t, x1 + t, y0 - t, y0, 0, h), (x0 - t, x1 + t, y1, y1 + t, 0, h)]
    for b in room['boxes']:
        (cx, cy), (sx, sy) = b['c'], b['s']
        out.append((cx - sx / 2, cx + sx / 2, cy - sy / 2, cy + sy / 2, 0, b['h']))
    for tb in room['tables']:
        cx, cy = tb['c']
        hw, hd = TABLE['w'] / 2, TABLE['d'] / 2       # yaw is 0 or pi, so the box stays axis-aligned
        out.append((cx - hw, cx + hw, cy - hd, cy + hd, TABLE['z'] - TABLE['top'], TABLE['z']))
        for sx in (-1, 1):
            for sy in (-1, 1):
                lx, ly = cx + sx * (hw - 0.015), cy + sy * (hd - 0.015)
                out.append((lx - 0.01, lx + 0.01, ly - 0.01, ly + 0.01, 0, TABLE['z']))
    return out


# ---------------------------------------------------------------------------------------------
# paths: a leg is one smooth motion (turn in place, a straight line, or a curve). Each is sampled
# at FPS with a trapezoidal speed profile, so the page plays it linearly in time.

def axle_of(pose):
    return to_world(pose, (AXLE, 0.0))


def origin_of(axle, yaw):
    return np.array([axle[0] - np.cos(yaw) * AXLE, axle[1] - np.sin(yaw) * AXLE])


def heading_yaw(direction, reverse=False):
    """Base yaw whose forward (-x) points along direction (or away from it, when reversing)."""
    dx, dy = direction
    return float(np.arctan2(dy, dx)) if reverse else float(np.arctan2(-dy, -dx))


def _wrap(a):
    return (a + np.pi) % (2 * np.pi) - np.pi


def _profile(states):
    """Dense (axle x, y, yaw) states -> base poses sampled in time with ramps. Returns (samples, seconds)."""
    st = np.asarray(states, float)
    d = np.hypot(*np.diff(st[:, :2], axis=0).T)
    da = np.abs(_wrap(np.diff(st[:, 2])))
    T = np.concatenate([[0], np.cumsum(np.maximum(d / SPEED, da / TURN))])   # time at cruise
    total = T[-1] + RAMP

    def metric(tau):
        if tau < RAMP:
            return tau * tau / (2 * RAMP)
        if tau < T[-1]:
            return tau - RAMP / 2
        return T[-1] - (total - tau) ** 2 / (2 * RAMP)
    n = max(2, int(np.ceil(total * FPS)) + 1)
    out = []
    unwrapped = np.concatenate([[st[0, 2]], st[0, 2] + np.cumsum(_wrap(np.diff(st[:, 2])))])
    for k in range(n):
        m = metric(total * k / (n - 1))
        x = np.interp(m, T, st[:, 0])
        y = np.interp(m, T, st[:, 1])
        a = np.interp(m, T, unwrapped)
        o = origin_of((x, y), a)
        out.append([round(float(o[0]), 4), round(float(o[1]), 4), round(float(a), 4)])
    return out, round(float(total), 2)


def turn(pose, yaw):
    """Turn in place (about the axle) to yaw, the short way round."""
    ax = axle_of(pose)
    a0 = pose[2]
    a1 = a0 + _wrap(yaw - a0)
    states = [(ax[0], ax[1], a) for a in np.linspace(a0, a1, 60)]
    path, t = _profile(states)
    return path, t, (*origin_of(ax, a1), a1)


def line(pose, to_axle, reverse=False):
    ax = axle_of(pose)
    states = [(*(ax + (np.asarray(to_axle) - ax) * u), pose[2]) for u in np.linspace(0, 1, 80)]
    path, t = _profile(states)
    return path, t, (*origin_of(to_axle, pose[2]), pose[2])


def curve(pose, points, reverse=False):
    """Catmull-Rom curve for the axle from its current spot through points; heading follows the tangent."""
    P = [axle_of(pose)] + [np.asarray(p, float) for p in points]
    P = [2 * P[0] - P[1]] + P + [2 * P[-1] - P[-2]]
    pts, tang = [], []
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[i - 1], P[i], P[i + 1], P[i + 2]
        a, bq, cq = -p0 + p2, 2 * p0 - 5 * p1 + 4 * p2 - p3, -p0 + 3 * p1 - 3 * p2 + p3
        for u in np.linspace(0, 1, 120, endpoint=False):
            pts.append(0.5 * (2 * p1 + a * u + bq * u ** 2 + cq * u ** 3))
            tang.append(0.5 * (a + 2 * bq * u + 3 * cq * u ** 2))      # exact tangent: no heading jump at the ends
    pts.append(P[-2])
    tang.append(P[-2] - P[-3])
    pts = np.array(pts)
    yaws = np.unwrap([heading_yaw(t, reverse) for t in tang])
    yaws += pose[2] + _wrap(yaws[0] - pose[2]) - yaws[0]          # continue from the current yaw
    states = [(p[0], p[1], a) for p, a in zip(pts, yaws)]
    path, t = _profile(states)
    return path, t, (*origin_of(pts[-1], yaws[-1]), float(yaws[-1]))


def start_yaw_for(pose, first_point, reverse=False):
    return heading_yaw(np.asarray(first_point) - axle_of(pose), reverse)

"""Fast forward kinematics for the right arm only (about 20 us per call).

The rest of the robot stays at REST, so everything up to the right shoulder is
computed once; only the five arm joints and the jaw are multiplied per call.
"""
import numpy as np
from kin import JOINTS, LIMITS, fk

VARS = ['Rotation_R', 'Pitch_R', 'Elbow_R', 'Wrist_Pitch_R', 'Wrist_Roll_R']
REST = {'Rotation_L': 1.57, 'Pitch_L': 3.3, 'Elbow_L': 3.0, 'Wrist_Pitch_L': 0.8,
        'Rotation_R': -1.57, 'Pitch_R': 3.3, 'Elbow_R': 3.0, 'Wrist_Pitch_R': 0.8, 'Wrist_Roll_R': 0.0}
JAW_OPEN, JAW_CLOSED = 0.7, 0.0   # radians of Jaw_R; the page maps 0..1 onto this range
# centre between the fingers, Fixed_Jaw_2 frame. y=-0.093 puts the fingertips (y=-0.106) 13 mm below it,
# so on a 30 mm block resting on the table they stop about 2 mm above the tabletop.
GRASP = np.array([-0.0085, -0.093, 0.0, 1.0])  # x: 1 mm clear of the fixed finger on a 30 mm block
TIP = np.array([0.0, -1.0, 0.0])             # finger direction, Fixed_Jaw_2 frame
CLOSE_AXIS = np.array([1.0, 0.0, 0.0])       # jaws close along this axis

_chain, _l = [], 'Fixed_Jaw_2'
while _l in JOINTS:
    _chain.append(_l)
    _l = JOINTS[_l]['parent']
_chain = _chain[::-1]
_first = [JOINTS[c]['name'] for c in _chain].index('Rotation_R')
_base = fk(REST)(JOINTS[_chain[_first]]['parent'])
_steps = [(c, JOINTS[c]['origin'], JOINTS[c]['name'], np.array(JOINTS[c]['axis'] or [0, 0, 1.0]))
          for c in _chain[_first:]]
_mj = JOINTS['Moving_Jaw_2']


def rot(axis, q):
    x, y, z = axis / np.linalg.norm(axis)
    c, s = np.cos(q), np.sin(q)
    C = 1 - c
    M = np.eye(4)
    M[:3, :3] = [[c + x * x * C, x * y * C - z * s, x * z * C + y * s],
                 [y * x * C + z * s, c + y * y * C, y * z * C - x * s],
                 [z * x * C - y * s, z * y * C + x * s, c + z * z * C]]
    return M


def links(q, jaw=JAW_CLOSED):
    """World transforms of every right-arm link from the shoulder down, plus Moving_Jaw_2."""
    d = dict(zip(VARS, q))
    M, out = _base.copy(), {}
    for link, O, name, ax in _steps:
        M = M @ O
        if name in d:
            M = M @ rot(ax, d[name])
        out[link] = M
    out['Moving_Jaw_2'] = out['Fixed_Jaw_2'] @ _mj['origin'] @ rot(np.array(_mj['axis']), jaw)
    return out


def jaw_frame(q):
    return links(q)['Fixed_Jaw_2']


def grasp_point(q):
    return (jaw_frame(q) @ GRASP)[:3]


def in_limits(q):
    return all(LIMITS[n][0] <= v <= LIMITS[n][1] for n, v in zip(VARS, q))

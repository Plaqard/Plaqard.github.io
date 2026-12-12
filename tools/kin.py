"""URDF loading and forward kinematics for the XLeRobot (read-only use of the robot repo)."""
import os
import xml.etree.ElementTree as ET
import numpy as np
import trimesh
from trimesh.transformations import euler_matrix, translation_matrix, rotation_matrix

URDF = os.environ.get(
    'XLEROBOT_URDF',
    os.path.expanduser('~/Desktop/research/Correll-Lab/xlerobot-pro/hardware/xlerobot/xlerobot.urdf'))
BASE = os.path.dirname(URDF)
R = ET.parse(URDF).getroot()


def T(o):
    if o is None:
        return np.eye(4)
    xyz = [float(v) for v in o.get('xyz', '0 0 0').split()]
    rpy = [float(v) for v in o.get('rpy', '0 0 0').split()]
    return translation_matrix(xyz) @ euler_matrix(*rpy, 'sxyz')


# child link -> joint info
JOINTS = {}
for j in R.findall('joint'):
    a, l = j.find('axis'), j.find('limit')
    JOINTS[j.find('child').get('link')] = dict(
        name=j.get('name'), parent=j.find('parent').get('link'), origin=T(j.find('origin')),
        axis=[float(v) for v in a.get('xyz').split()] if a is not None else None,
        lim=(float(l.get('lower')), float(l.get('upper'))) if l is not None and l.get('lower') else None,
        type=j.get('type'))
LIMITS = {J['name']: J['lim'] for J in JOINTS.values() if J['lim']}


def fk(pose):
    """Return a function link -> 4x4 world transform for a {joint: angle} pose (slow, general)."""
    cache = {}

    def W(link):
        if link in cache:
            return cache[link]
        if link not in JOINTS:
            m = np.eye(4)
        else:
            J = JOINTS[link]
            m = W(J['parent']) @ J['origin']
            q = pose.get(J['name'], 0.0)
            if q and J['axis']:
                m = m @ rotation_matrix(q, J['axis'])
        cache[link] = m
        return m
    return W


def link_verts(link):
    """Visual mesh vertices of a link, in the link's own frame."""
    for l in R.findall('link'):
        if l.get('name') != link:
            continue
        out = []
        for v in l.findall('visual'):
            g = v.find('geometry/mesh')
            if g is None:
                continue
            m = trimesh.load(os.path.join(BASE, g.get('filename')), force='mesh')
            m.apply_scale([float(x) for x in g.get('scale', '1 1 1').split()])
            m.apply_transform(T(v.find('origin')))
            out.append(m.vertices)
        return np.vstack(out) if out else None

"""Export the URDF as a jointed GLB rig (each link a node), plus the joint table the page uses."""
import os, json
import numpy as np
import trimesh
from kin import R, JOINTS, BASE, T

HERE = os.path.dirname(os.path.abspath(__file__))
from trimesh.transformations import euler_matrix
scene=trimesh.Scene(base_frame='rig_root')
scene.graph.update(frame_to='world',frame_from='rig_root',matrix=euler_matrix(-np.pi/2,0,0))  # ROS z-up -> glTF y-up
joints={}
for child,J in JOINTS.items():
    jn='J_'+J['name']
    scene.graph.update(frame_to=jn,frame_from=J['parent'],matrix=J['origin'])
    scene.graph.update(frame_to=child,frame_from=jn,matrix=np.eye(4))
    if J['type'] in ('revolute','continuous') and J['axis']: joints[J['name']]={'node':child,'axis':J['axis']}
STATS=[]
n=0
for l in R.findall('link'):
    for v in l.findall('visual'):
        g=v.find('geometry/mesh')
        if g is None: continue
        m=trimesh.load(os.path.join(BASE,g.get('filename')),force='mesh')
        m.apply_scale([float(x) for x in g.get('scale','1 1 1').split()])
        m.merge_vertices()
        target=min(len(m.faces),20000) if 'raskog' in g.get('filename') else int(min(len(m.faces), max(1200, 0.3*len(m.faces)), 7000))
        if target<len(m.faces): m=m.simplify_quadric_decimation(face_count=target)
        STATS.append(len(m.faces))
        c=v.find('material/color'); rgba=[float(x) for x in c.get('rgba').split()] if c is not None else [.3,.3,.3,1]
        m.visual=trimesh.visual.TextureVisuals(material=trimesh.visual.material.PBRMaterial(baseColorFactor=rgba,metallicFactor=0.1,roughnessFactor=0.7))
        gname=f"{l.get('name')}__vis{n}"; n+=1
        scene.add_geometry(m,node_name=gname,geom_name=gname,parent_node_name=l.get('name'),transform=T(v.find('origin')))
out = os.path.join(HERE, '..', 'assets', 'xlerobot-rig.glb')
scene.export(out); print(n,'meshes',sum(STATS),'faces',os.path.getsize(out)//1024,'KB')
# keep tasks/poses already in the demo file; refresh only the joint table
demo_path = os.path.join(HERE, '..', 'assets', 'xlerobot-demo.json')
p = json.load(open(demo_path)) if os.path.exists(demo_path) else {}
p['joints'] = joints
json.dump(p, open(demo_path, 'w'))

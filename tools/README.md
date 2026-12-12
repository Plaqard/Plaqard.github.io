# Robot demo tools

Offline tools behind the 3D robot in the hero. They read the XLeRobot URDF from the
robot repo (read-only; set `XLEROBOT_URDF` if it lives somewhere else) and write
into `assets/`. Nothing here runs on the website.

| File | What it does |
|---|---|
| `kin.py` | Loads the URDF; general forward kinematics; link mesh vertices. |
| `base.py` | The room (walls, furniture, tables) and drive paths for the two-wheel base. |
| `arm.py` | Fast forward kinematics for the right arm, the grasp point and joint limits. |
| `export_rig.py` | Exports the URDF as the jointed `assets/xlerobot-rig.glb` and the joint table in `xlerobot-demo.json`. Only needed if the robot model changes. |
| `plan_tasks.py` | Solves every pose with IK and writes the tasks (props + keyframes) into `xlerobot-demo.json`. |
| `check_tasks.py` | Replays the tasks (arm and base) at 60 fps exactly as the page does and fails on snaps, any part of the robot or a carried block passing through walls, furniture, tables or blocks, driving within 3 cm of an obstacle, and off-centre grabs or drops. |

## Setup

```bash
python3 -m venv .venv && .venv/bin/pip install numpy trimesh
```

## Changing or adding a task

1. Edit the task section at the bottom of `plan_tasks.py`. A task is a list of
   blocks (`props`) and keyframes; `pick_place()` builds a whole pick-and-place.
2. Run the planner (a few minutes the first time; solved poses are cached in `tools/.ik_cache.json`):

   ```bash
   .venv/bin/python tools/plan_tasks.py
   ```

3. Run the checker; it must print no `FAIL` lines:

   ```bash
   .venv/bin/python tools/check_tasks.py
   ```

4. Bump `xlerobot-demo.json?v=` in `hero3d.js` and `hero3d.js?v=` in `index.html`.
5. Look at it: each sheet in the hero (`<figure class="sheet" data-task="<id>">` in `index.html`) plays one task.
   `?debug` exposes `window.__dbg.advance(seconds)` to step all demos in the console.

## Keyframe format

```json
{ "pose": "stack0.at_src", "via": ["stack0.at_src~1", "..."], "jaw": 0, "t": 0.45,
  "grab": "s1" }
```

- `pose`: a name in `poses` (or `"rest"`). `via` (optional): poses to pass through on the way.
- `jaw`: 0 closed, 1 open. `t`: seconds to get there (eased in and out).
- `grab` / `drop`: attach a block to the gripper on arrival, or release it; `at` is where a
  dropped block settles.
- `drive` (optional): a path in `paths` for the base to follow during this key. Paths are lists
  of base poses `[x, y, yaw]`, sampled 15 times a second with their own speed-up and slow-down,
  so the page plays them linearly. The `Drive` helper in `plan_tasks.py` builds them from turns,
  straight lines and curves.

Each task also sets `view` (`table`, `room` or `follow`), `head` (`look` follows the cursor or
the gripper; `scan` sweeps the depth camera) and `map` (`build` clears and fills the occupancy
grid; `keep` shows the last one).

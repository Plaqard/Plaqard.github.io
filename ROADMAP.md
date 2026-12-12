# Robot demo roadmap

The hero robot is the first thing visitors see. Right now it moves a block, then
pours coffee. The pour doesn't hold up: liquid made of droplets looks fake next to a
precise CAD robot. This roadmap replaces it with a set of tasks that each read
instantly and look right.

## What a good hero task looks like

1. **Readable in 3 seconds, with no caption.** "It stacked blocks" or "it drove
   around the room" should be obvious at a glance.
2. **Rigid objects only.** Blocks, bins, drawers, buttons. No liquids, cloth or
   anything deformable: those need real physics to look believable, and the
   blueprint style makes fakery obvious.
3. **Uses what the model really has.** Two 5-joint arms with grippers, a
   pan/tilt head with the depth camera, and a 2-wheel base. Every pose comes from
   IK on the real URDF and is collision-checked, like the block demo.
4. **Tells the "Now" story.** The headline says *teaching a robot to map a room,
   then drive it*. The best demo is one that shows exactly that.
5. **Honest.** It's a simulation from the URDF, not footage. The page should say so
   in small print, and no demo should imply something the real robot hasn't done.
6. **Cheap.** Holds 60 fps on a phone, the whole loop stays under about a minute,
   and it pauses offscreen (as now).

## Candidate tasks

| Task | What it shows | Reads well? | Effort | Notes |
|---|---|---|---|---|
| **Head follows the cursor** | The depth camera "looks at" the visitor | Very | S | Uses the head pan/tilt joints. Interactive, works alongside any task. |
| **Stack three blocks** | Precise pick and place | Very | S | Reuses the top-down grasp and the IK solver. Natural follow-on to the current demo. |
| **Sort by colour into two bins** | Simple decision-making | Very | S–M | Highlight colour plus white blocks; bins are boxes on the table. |
| **Two-arm handoff** | Bimanual coordination | Yes | M | The left arm passes a block to the right. Needs IK for the left arm (mirror of the right). |
| **Open a drawer, place, close** | Articulated objects | Yes | M | A drawer on a slide joint; the gripper hooks the handle. |
| **Press a button / flip a switch** | Small, satisfying contact | Yes | S | Good as a beat inside a longer sequence, e.g. "press to start". |
| **Drive and map the room** | SLAM + Nav2, the actual current project | Very | L | The base drives a loop on the floor grid; a depth-camera cone sweeps; the floor paints in with the real RTAB-Map scan. Camera pulls back to frame it. |
| ~~Pour coffee~~ | — | No | — | Drop. Liquids don't fit the style (see principle 2). |
| ~~Wipe / fold cloth~~ | — | No | — | Deformable; same problem. |

## Phases

### Phase 0 · Foundation ✅ done (December 2026)

- **Remove the coffee pour.** Done: replaced by block stacking.
- **Move the tools into the repo.** The IK solver, the collision checker and the
  rig exporter currently live in a temporary scratch folder that can be wiped.
  Done: they're in [`tools/`](tools/README.md), with a short note on how to re-run them.
- **Make tasks data, not code.** Each task becomes a list of keyframes plus
  props in `xlerobot-demo.json`. The page plays any task, so adding one stops
  meaning editing `hero3d.js`. Done: `tools/plan_tasks.py` writes the tasks; the page plays any of them.
- **Automated checks.** Before shipping a task, a script steps it at 60 fps and
  fails on any snap (a jump in a single frame), any finger through an object,
  and any object through the table. This catches the bugs that slipped
  through this week. Done: `tools/check_tasks.py`.

### Phase 1 · Quick wins ✅ done (December 2026)

- **Head follows the cursor**, on desktop. On touch devices it glances around on its own.
- **Stack three blocks**, replacing the coffee scene. The loop becomes: move a block, then stack three.
- **Caption line** under the robot: *Simulated from the XLeRobot's URDF.*

### Phase 2 · Drive, map and fetch ✅ done (December 2026)

The hero shows the three demos side by side, all running at once on their own drawing sheets
(stacked on phones), each with a live status line:

1. **Move an object.** The arm moves a block across the table and back.
2. **Map a room.** The camera pulls back and a room draws in. The robot drives a loop, with
   its wheels turning to match the distance travelled, while the head sweeps its depth
   camera (shown as a faint cone). An occupancy grid fills in on the floor wherever the
   camera can see, ray by ray, as in SLAM. Furniture leaves unseen shadows behind it.
3. **Fetch: arm and base together.** The robot picks a block off the first table, reverses,
   drives along a dashed planned route across the mapped room, docks at the second table
   and sets the block down, then drives home, on a finished map. The camera follows it so the block stays visible.

The room is synthetic, not the real RTAB-Map scan: the real map is a whole floor, which
would shrink the robot to a dot. `tools/check_tasks.py` now replays the base too, and fails
if any part of the robot touches a wall, furniture or table, or comes within 3 cm while driving.
Stacking three blocks was dropped from the loop.

Ideas left from this phase:
- Smoother navigation (driving and turning at once instead of stop-and-turn).
- Show the real lab map in the journey section side by side with the simulated one.

### Phase 2½ · Let visitors drive ✅ done (December 2026)

Sheet 04 under the hero (`playground.js`): drive with WASD, arrows or a touch stick; click the floor
or the minimap to send it (A* on the 2.5 cm grid, pure pursuit on the axle, reverse and replan when
stuck); the depth camera maps as it goes, and auto-explore chases frontiers. The arm has joint
sliders and a reach mode where the gripper follows the cursor by IK, so the block can be grabbed by
hand. The fetch mission reuses the checked poses from this planner, with docking and undocking as
straight scripted moves. A ⌘K menu can send the robot commands from anywhere on the page.

### Phase 3 · Range

- Two-arm handoff.
- Drawer: open, place a block, close.
- Colour sorting.
- Optional: small chips under the robot ("Move · Map · Fetch") so visitors can pick a task.

## Open questions

- **Accuracy check:** do you want any task to mirror something the real robot
  has done (for example, the first mapping run)? If so, show its caption and
  date, like the journey section does.

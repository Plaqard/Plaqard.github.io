# plaqard.github.io

Charlie Hsu's site. Plain HTML, CSS and JS on GitHub Pages: no build step.

## Layout

| File | What it is |
|---|---|
| `index.html` | All content: the "Now" hero, the work index, the six journey chapters, papers, contact |
| `style.css` | All styles, including the journey visuals. Buttons (`.btn`, `.more`, `.vis-more`, `.dt-nav`) share one block near the end: colour sweeps in on hover, and an `<i class="ar" data-a="→">` inside is the arrow that rolls through |
| `map.js` | The site is one floor plan of screen-sized rooms (sizes from `--gx`, `--top`, `--bot`). `layout()` puts Home (`STEPS[0]`) in the middle and the experiences on an orbit round it, wide enough that rooms never touch at any angle, joined to Home by plain spokes; rooms are grouped by kind (`GROUP`: Robots, AI & vision, Papers, Also), and `STEPS` sets that order for the orbit, the room bar and the list. The orbit turns (`OMEGA`) only while the whole map is showing. You change rooms with the room bar at the bottom (every room is a button), a link, or by clicking a room on the map, and the camera flies straight there. Scrolling and swiping never change rooms; they only move you through a room taller than the screen. Shrinks a room's `.st-in` (`--k`) if its contents would spill, and on a phone grows the room instead once they'd get too small. `0` or Map shows the whole orbit with group labels and each room's headline number (pan, pinch, hover, click a room). On a phone a sideways swipe goes to the next room in the bar. **List view**: `html.list` (the List button, `?view=list`, or automatic on devices that ask to save data or have little memory; the choice is remembered) shows the same rooms as one ordinary scrolling page instead. When nothing is moving it runs no per-frame code at all |
| `map3d.js` | The whole map, in 3D: a lit platform per room with a model of its project (`MODELS`, one entry per room key), a point-cloud landscape with a LiDAR sweep, name tags, hover cards, drag / zoom. `map.js` loads it once the page is idle and calls `open()` and `enter(room)`; the camera pulls back out of a room and dives into the next. Renders only while it is open (~30 fps at rest, and it lowers its own resolution on slow devices). The walls on the XLeRobot platform are `assets/rtabmap.png` stood up. It also draws two stills, once: Contact's backdrop and the model in Papers. Without WebGL, `map.js` falls back to its flat map. The site opens on it unless the link names a room (`#w-nist`) or the list view is on: the script in `index.html`'s head hides the rooms (`m3-boot`) and `boot3d()` in `map.js` opens it, or shows Home if it can't load within 8 s. `.m3-intro` is the line of text on it |
| `main.js` | Room visuals that play when you arrive: the SLAM map (drawn once it finishes), the planetarium stars, the FPS cubes (each redrawn only at its own frame rate, splats stamped from one sprite), count-ups; the cursor coordinates; copy buttons (`data-copy="text"`). All of them stop when their room is off screen or the whole map is showing |
| `sim.js` | Robot model for the hero: loads the robot rig and task data, the blueprint look, the room, the occupancy map and the depth-camera scan |
| `hero3d.js` | The three robot demos in the hero (pick and place, mapping, fetch), running at once on three sheets that share one canvas; each plays a task from `assets/xlerobot-demo.json`. Renders at 24 fps at most, pixel ratio ≤ 1.25, and its frame loop stops completely when Home is off screen or the whole map is showing |
| `vendor/three/` | three.js 0.160.0 (MIT, from the npm package), served from the site so the 3D demos don't depend on a CDN; the import map in `index.html` points `three` and `three/addons/` here. To upgrade, copy the same files from a newer npm release |
| `details.js` | Click-to-learn-more: the project data (from the resume and page text only) and the detail sheet. Opened by the work index, each chapter's "How it works" button, tool chips, numbers, the journey drawings (parts marked `data-more` / `data-step`), and the pins on the hero robots. `#more-<key>` links straight to one |
| `slam.js` | The XLeRobot room's playable map: the real RTAB-Map scan, A* planning in the browser, and the robot driving there. Stops completely when the robot is parked |
| `rust.js`, `assets/wasm/` | The Rust room: [gridrace](https://github.com/Plaqard/gridrace), [lostbot](https://github.com/Plaqard/lostbot) and [sandtable](https://github.com/Plaqard/sandtable) on one canvas. All three `.wasm` files export the same functions (listed at the top of `rust.js`). To update one: build it with `cargo build --release --target wasm32-unknown-unknown`, copy the `.wasm` into `assets/wasm/`, and bump the `?v=` in `load()`. Loads when you first arrive; stops when the room is off screen |
| `work/`, `sitemap.xml`, `robots.txt` | One shareable page per project. Made by `node tools/pages.mjs` from `details.js`: **run it after editing `details.js`**. Add `--cards` (needs Chrome and the local server on 8765) to redraw the link-preview pictures and app icon in `assets/` |
| `palette.js` | The ⌘K / Ctrl K / `/` command menu: jump to sections, open a project's details, or open links |
| `tools/` | Offline IK planner and checker that generate those tasks (see `tools/README.md`) |
| `404.html` | "Off the map" page |
| `assets/` | Rig + demo poses, RTAB-Map scan, redacted resume (no phone or address: strip them from any new version), social card, touch icon |

## Keeping "Now" current

The first screen should always be what I'm working on right now.

1. In `index.html`, edit the hero: the kicker (`Now · …`) and the `hero-line` sentence.
2. Add the new work as the **first** chapter, and move the old one down (see below).
3. Update `Updated <month year>` in the footer.
4. If the hero visual changes, swap or remove `#hero-3d` and the `hero3d.js` script tag.

## Adding a project room

Each room shares one key, e.g. `rover`. Add:

1. `index.html` → a `<section class="station" id="…" data-place="KEY">` in `.world` (copy one: tag, `.chapter` text, `.st-vis` figure).
2. `style.css` → place it in `.world`'s `grid-template-areas` and add `.station[data-place=KEY]{grid-area:KEY}`.
3. `index.html` → a link in `.places` and in the Now room's `.index`.
4. `map.js` → add the key to `STEPS` (the order of the hallway).
5. `details.js` → its detail-sheet entry.
6. `map3d.js` → a model for it in `MODELS`, and a spot in the layout lists in `arrange()` (they hold nine rooms round Home).

## Cache busting

GitHub Pages caches for about 10 minutes. After changing `style.css` or `main.js`,
bump the `?v=N` on its tag in `index.html` (and on `style.css` in `404.html`).
`map.js` imports `./map3d.js?v=N`: bump it there when `map3d.js` changes.
`hero3d.js` and `map3d.js` both import `./sim.js?v=N` (keep the numbers equal, or the robot loads twice); bump it when `sim.js` changes, and bump the JSON's `?v=` inside `sim.js`.

## Facts

Every figure on the site comes from the resume. Visuals marked "illustrative" in
their captions are drawings of what the work does, not logged data.

## Driving the robot on the map

"Drive the robot" on the 3D map (`drive()` in `map3d.js`) is a toy version of the robot's real job: WASD, arrows or a thumb stick; the landscape lights up where the depth camera looks; driving up to a platform offers its room. `map3d.js` loads the robot model (`sim.js`) after the map is already on screen, so the map never waits for it.

Rooms behind their words show a still of their own platform, drawn once by `drawStills()` in `main.js` (not on phones). Room colors are `--rg` in `style.css` and match the map's groups.

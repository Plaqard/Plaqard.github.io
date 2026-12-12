# plaqard.github.io

Charlie Hsu's site. Plain HTML, CSS and JS on GitHub Pages: no build step.

## Layout

| File | What it is |
|---|---|
| `index.html` | All content: the "Now" hero, the work index, the six journey chapters, papers, contact |
| `style.css` | All styles, including the journey visuals |
| `map.js` | The site is one floor plan of screen-sized rooms (sizes from `--gx`, `--top`, `--bot`). `layout()` puts Home (`STEPS[0]`) in the middle and the experiences on an orbit round it, in `STEPS` order; the orbit is wide enough that rooms never touch at any angle, and it slowly turns (`OMEGA`, one turn every 160 s, faster on the whole map, off with reduced motion). One hallway loops through it all (`SEGS`): out from Home along a spoke, round the orbit, back in along a spoke. Scrolling, swiping and the arrow keys move the camera continuously along it, like a page that never ends; on the hallway the camera rides with the orbit, so whatever you're reading holds still. It eases back mid-hallway so you can see both rooms. Stop just short of a room (`SNAP`) and it eases square; stop mid-hallway and it stays. Shrinks a room's `.st-in` (`--k`) if its contents would spill; tall phone rooms scroll through. The bottom bar jumps to previous / next the short way round and shows how far round you are. `0` or Map shows the whole orbit (pan, pinch, click a room). Also draws the spokes and arcs, a sign in each hallway naming where it leads, and the line that fills in as you walk it |
| `main.js` | Room visuals that play when you arrive: the SLAM map, the planetarium stars, the FPS cubes, count-ups; the cursor coordinates |
| `sim.js` | Robot model for the hero: loads the robot rig and task data, the blueprint look, the room, the occupancy map and the depth-camera scan |
| `hero3d.js` | The three robot demos in the hero (pick and place, mapping, fetch), running at once on three sheets that share one canvas; each plays a task from `assets/xlerobot-demo.json` |
| `vendor/three/` | three.js 0.160.0 (MIT, from the npm package), served from the site so the 3D demos don't depend on a CDN; the import map in `index.html` points `three` and `three/addons/` here. To upgrade, copy the same files from a newer npm release |
| `details.js` | Click-to-learn-more: the project data (from the resume and page text only) and the detail sheet. Opened by the work index, each chapter's "How it works" button, tool chips, numbers, the journey drawings (parts marked `data-more` / `data-step`), and the pins on the hero robots. `#more-<key>` links straight to one |
| `palette.js` | The ⌘K / Ctrl K / `/` command menu: jump to sections, open a project's details, or open links |
| `tools/` | Offline IK planner and checker that generate those tasks (see `tools/README.md`) |
| `404.html` | "Off the map" page |
| `assets/` | Rig + demo poses, RTAB-Map scan, redacted resume, social card, touch icon |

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

## Cache busting

GitHub Pages caches for about 10 minutes. After changing `style.css` or `main.js`,
bump the `?v=N` on its tag in `index.html` (and on `style.css` in `404.html`).
`hero3d.js` imports `./sim.js?v=N`; bump it when `sim.js` changes, and bump the JSON's `?v=` inside `sim.js`.

## Facts

Every figure on the site comes from the resume. Visuals marked "illustrative" in
their captions are drawings of what the work does, not logged data.

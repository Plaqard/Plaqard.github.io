# plaqard.github.io

Charlie Hsu's site. Plain HTML, CSS and JS on GitHub Pages: no build step.

## Layout

| File | What it is |
|---|---|
| `index.html` | All content: the "Now" hero, the work index, the six journey chapters, papers, contact |
| `style.css` | All styles, including the journey visuals |
| `main.js` | Scroll logic: reveals, the sticky journey stage, the SLAM map, the progress rail, count-ups |
| `sim.js` | Robot model for the hero: loads the robot rig and task data, the blueprint look, the room, the occupancy map and the depth-camera scan |
| `hero3d.js` | The three robot demos in the hero (pick and place, mapping, fetch), running at once on three sheets that share one canvas; each plays a task from `assets/xlerobot-demo.json` |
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

## Adding a journey chapter

Each chapter shares one key, e.g. `rover`. Add, in order:

1. `index.html` → an `<article class="chapter" data-ch="KEY" id="…">` in `.chapters`.
2. `index.html` → a `<div class="panel" data-for="KEY" aria-hidden="true">` visual in `.stage-inner`.
3. `index.html` → a rail link `<a href="#id" data-to="KEY">` and an `.index` entry; bump the `/ 06` count.
4. `main.js` → `NAMES` and `LABELS` entries for the key.

## Cache busting

GitHub Pages caches for about 10 minutes. After changing `style.css` or `main.js`,
bump the `?v=N` on its tag in `index.html` (and on `style.css` in `404.html`).
`hero3d.js` imports `./sim.js?v=N`; bump it when `sim.js` changes, and bump the JSON's `?v=` inside `sim.js`.

## Facts

Every figure on the site comes from the resume. Visuals marked "illustrative" in
their captions are drawings of what the work does, not logged data.

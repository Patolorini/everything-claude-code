# Report: grayscale structure and WC doors (Espocentro 3D, Padiglione A)

Date: 2026-11-30. Branch `claude/pensive-wozniak-pgi5nh`. This is one commit,
"feat: grayscale structure and WC doors", and it was not pushed.

Request, translated from Italian:
- (A) make the structure grey, with colour only on the electrical boards;
- (B) replace the WC rooms with closed doors that open outward and carry the "WC" lettering.

## What changed

### Part A: grayscale
- **Colour constants.** Every structural colour is now a named hex constant next to the code that uses it:
  - `PALETTE` in `js/scene.js`
  - `COLORS` in `js/stands.js`
  - `OVERLAY_COLORS` in `js/editor.js`
  - `HIGHLIGHT_COLORS` in `js/boards.js`

  All four are exported for Node tests.
- **Hall (`scene.js`).** These are now neutral greys (R = G = B):
  - scene background `0xe4e4e4` (this is also the top-view background) and the outside ground `0x8c8c8c`
  - ceiling, beams, and light strips (`0xf8f8f8`)
  - the bar block and its label
  - the exit frame `0xe0e0e0` (emissive `0x3c3c3c`)
  - the exit sign: light grey `#f2f2f2` with dark `#2e2e2e` text, still reading "USCITA  EXIT"
- **Lights.** The hemisphere, fill and sun lights are now neutral white/grey, so grey materials do not render beige.
- **Brick texture.** It is drawn from 7 grey shades (`0x6c`..`0xa6`) on a lighter mortar (`0xd2d2d2`), with dark grey speckle. It still reads clearly as running-bond brick (see the WC door screenshot).
- **Concrete texture.** The noise used to have a blue offset (`v-3`); it is now equal on all channels.
- **Stands (`stands.js`).**
  - Panels are `0xf5f5f5` and rods `0x3a3a3a`.
  - Lanterns keep their shape and alternate dark grey `0x4a4a4a` and white `0xf4f4f4`, with grey emissive. The caps are `0x222222`.
- **Boards.**
  - Main boards are saturated blue `0x1450e6`.
  - Stand boards are saturated orange `0xe8590c`. My first choice, `0xf57a0a`, looked yellow under the top light, so I darkened it.
  - The selected-board highlight stays a colour: cyan `0x18d2ec`, or red `0xe0303a` when the board is locked. The old amber would not have shown up on an orange board.
- **Wall editor overlays.** These are grey only:
  - the selection band is dark `0x262626` over the white panels;
  - the endpoint handles are white squares with a dark border (they used to be round);
  - the rotate handle is a dark disc with a white ring.

  I made the endpoints square because round white handles looked like the white lanterns seen from above.

### Part B: WC doors
- **Config.** `CONFIG.wcs` now holds only `{id, x, z}` (wc-1 at x 2, wc-2 at x 68, z 18.5). The new `CONFIG.wcDoor` is `{w: 0.9, h: 2.1}`. The main boards are unchanged at z 19.2.
- **Geometry helper.** `scene.js` has a new pure helper, `wcDoorRect(wc, cfg)`. It returns `{x, x0, x1, y0, y1, w, h, z: 19.5, side: 'right'}`.
- **Scene.** The labelled WC blocks are gone. In their place, a closed door is drawn on the inner face of the z = 19.5 wall at each WC's x. It sits just in front of the solid brick, which keeps no gap. Each door has:
  - a grey leaf, 0.9 x 2.1 x 0.04 m, tagged `userData.kind = 'wcDoor'` with `wcId`. Its +z face is a CanvasTexture with "WC" in near-white on the grey leaf, plus two faint recessed-panel outlines (`texture.userData.text = 'WC'`).
  - a light grey frame (two posts and a head);
  - a dark handle (back plate and lever).

  The group is rotated by pi, so the lettered face points into the hall.
- **Walk collision.** `walk.js` has a new pure `fixedObstacles(C)`, which returns only the 4 sides of the bar. `boxSegments` moved above the Node export. Walk mode uses `fixedObstacles`, and `EC.nav.obstacles()` exposes the list it really uses. A walker can now go all the way to the wall (z 19.2) at the old WC positions.
- **Untouched.**
  - `CONFIG.exits` is unchanged and the exits did not move.
  - The perimeter wall stays solid.
  - Warnings still read only `CONFIG.exits`.

### Docs
- README:
  - a new grayscale paragraph;
  - the handle description;
  - stand boards described as orange;
  - the WC row in the config table;
  - the "Limiti noti" lines about collision and the WC doors.
- Header comments in `config.js`, `scene.js`, `stands.js`, `walk.js` and `editor.js` are updated to match.

## Decisions
- **Warning markers stay red.** Discs, poles and cones keep `0xe02020` because they are a safety signal. The smoke grey check skips the `warningMarker` and `warningsOverlay` subtrees.
- **The HTML interface is unchanged:** toolbar, panels, buttons, labels and the amber active-button style.
  - **One deliberate exception:** the legend swatches in `#boards-panel`. They show the 3D board colours, and the old grey stand swatch would now be wrong. They now read `#1450e6` (principale) and `#e8590c` (stand).
- **The WC door is drawn in front of the wall, not set into a niche.** The brick wall has no gap at a WC: a raycast hits the wall at WC x - 0.4, x and x + 0.4. A niche would have meant cutting the wall, and the request requires the wall to stay solid.
- **The door is not an obstacle.** It stands out only 4 to 7 cm, and the walker's radius already keeps them 0.3 m from the wall.
- **`wc.z` (18.5) is kept as asked but is not used for drawing.** The door always sits on the z = 19.5 wall. This is documented in `config.js`.

## RED / GREEN evidence

### RED 1: tests written first, before any implementation
Command: `node --test espocentro-3d/tests/*.test.js`

```
# tests 181
# pass 160
# fail 21
not ok 33 - WCs are doors in the z=19.5 wall: centres only (id, x, z), size in CONFIG.wcDoor
not ok 103 - scene.js PALETTE names every structural colour of the hall      error: 'PALETTE exported'
not ok 108 - stands.js: panels, rods and lanterns are grey ...                 error: "Cannot destructure property 'mainBoard' of 'COLORS' as it is undefined."
not ok 113 - wcDoorRect: centred on the WC x, ...                             error: 'wcDoorRect is not a function'
not ok 165 - fixedObstacles: the four sides of the bar counter, nothing else  error: 'fixedObstacles is not a function'
not ok 166 - the walker can now stand where the old WC blocks were ...        error: 'fixedObstacles is not a function'
... (21 failures in total)
```

### RED 2: the colours pulled out into constants, still with the old values
Command: `node --test espocentro-3d/tests/palette.test.js`

```
not ok 2 - every hall colour (scene, canvases, lights) is a neutral grey   error: 'PALETTE.background = 0xdfe8ee is not a neutral grey'
not ok 3 - the brick texture still reads as brick ...                      error: 'mortar too close to brick shade 0xc49668'
not ok 4 - the exit sign keeps a readable contrast ...                     error: 'exit markings are light grey / white'
not ok 6 - stands.js: panels, rods and lanterns are grey ...               error: 'COLORS.standWall = 0xf7f7f4 is not a neutral grey'
not ok 7 - main boards are a saturated blue                                error: 'main board 0x062a6e is not blue-dominant'
not ok 8 - stand boards are a saturated orange                             error: 'stand board 0x1c2127 is not orange'
not ok 9 - wall editor overlays ... are neutral ...                        error: 'OVERLAY_COLORS.highlight = 0xf2b234 is not a neutral grey'
# pass 3
# fail 7
```

### RED 3: the new smoke checks run against the old code
Setup: the HEAD tree was exported with `git archive` to a scratch folder and the new `smoke.mjs` copied into it.

Command: `SMOKE_OUT_DIR=<tmp> node espocentro-3d/tests/smoke.mjs`

```
SMOKE FAIL: WC blocks still drawn: 2
SMOKE FAIL: expected 2 WC door meshes, got 0
SMOKE FAIL: no WC door mesh for wc-1
SMOKE FAIL: no WC door mesh for wc-2
```

The scene contract failures above stop the smoke run, so the grayscale step never ran. A second RED run used a copy that carries on past them, and it added:

```
SMOKE FAIL: scene background is not grey: #dfe8ee
SMOKE FAIL: canvas texture of floor has 63603 coloured pixels, e.g. rgb(104,104,101)
SMOKE FAIL: Mesh colour is not grey: #8f9a86
SMOKE FAIL: canvas texture of wall has 131072 coloured pixels, e.g. rgb(203,187,163)
SMOKE FAIL: canvas texture of Mesh has 59126 coloured pixels, e.g. rgb(19,165,56)
SMOKE FAIL: Mesh colour is not grey: #1f8f3a
SMOKE FAIL: Mesh emissive is not grey: #0b3d18
SMOKE FAIL: main board main-1 not blue-dominant: #062a6e
SMOKE FAIL: stand board s1-b1 not orange: #1c2127
SMOKE FAIL: EC.nav.obstacles is not a function
```

### GREEN
Command: `node --test espocentro-3d/tests/*.test.js`

```
# tests 181
# pass 181
# fail 0
```

Command: `SMOKE_OUT_DIR=<scratchpad>/shots node espocentro-3d/tests/smoke.mjs` (exit 0)

```
grayscale: 256 non-board objects, 5 canvas textures, 380928 pixels checked; skipped {"board":6,"boardOverlay":1,"warningsOverlay":0}; boards {"main":2,"stand":4}
...
SMOKE OK
```

## Tests added or changed
- **New `tests/palette.test.js` (10 tests).** It checks that:
  - every `PALETTE` entry and the structural `COLORS` and `OVERLAY_COLORS` are R = G = B;
  - the brick still reads as brick (at least 5 shades, a spread of at least 30 levels, mortar at least 20 levels from every shade);
  - the exit sign and WC lettering have enough contrast;
  - main boards are blue-dominant and stand boards orange;
  - the two kinds of editor handle can be told apart;
  - the board highlight is coloured and differs from both board colours.
- **New `tests/scene.test.js` (6 tests)** for `wcDoorRect`. It checks:
  - the door is centred on the WC's x, sized from `CONFIG.wcDoor`, and on the z = 19.5 wall;
  - it fits inside the wall and does not overlap any exit;
  - it is not an exit;
  - the main boards do not cover the doors;
  - its inputs are not mutated.
- **`tests/walk.test.js` (+4 tests):**
  - `fixedObstacles` returns exactly the bar;
  - a walker reaches z 19.2 at both WC x positions;
  - the bar still blocks;
  - CONFIG is not mutated.
- **`tests/config.test.js`.** The test that pinned the old WC footprint (3 x 2) is now two tests: the bar footprint, and the WCs as `{id, x, z}` plus `CONFIG.wcDoor`.
- **`tests/smoke.mjs`:**
  - **WC block check replaced.** For each WC there is now a `wcDoor` mesh with:
    - x equal to the WC's x;
    - its centre just inside the z = 19.5 face, standing on the floor;
    - 0.9 x 2.1 geometry;
    - its lettered face pointing into the hall;
    - a canvas map on material index 4 with `userData.text 'WC'` and drawn lettering pixels;
    - from inside the hall, a raycast hits the lettered face first.
  - **Exit-gap raycast extended.** The wall is solid at each WC x and at x +/- 0.4, and no exit sits at a WC.
  - **New `checkGrayscaleAndWcDoors`.** It adds 4 stand boards and selects one, then traverses `EC.api.scene`:
    - every material `color` and `emissive`, every light (including the hemisphere ground colour) and the background must be R = G = B;
    - every CanvasTexture is drawn into a 2D context and every pixel must have |R-G| and |G-B| <= 2;
    - the subtrees of `board`, `boardOverlay`, `warningMarker` and `warningsOverlay` are skipped;
    - main boards must be blue-dominant and stand boards orange;
    - the board highlight must not be grey;
    - `EC.nav.obstacles()` must be exactly the bar's 4 sides, and the walker must reach the wall at both WC positions while the bar still blocks.

  It then takes three screenshots.

## Screenshots
Saved in `/tmp/claude-0/-home-user-everything-claude-code/c39c0118-6b23-5704-a7e5-cb40a6cfc6e1/scratchpad/shots/` and not committed:
- **`espocentro-wc-door.png`** (walk view looking at wc-1). The grey brick wall shows clear mortar courses. A closed mid-grey door with a light frame, two faint recessed panels and a large white "WC" sits in the long wall near the corner. The handle is a small dark lever. The blue main board main-1 stands beside it. The floor is grey concrete, and the only colour in the scene is the blue board.
- **`espocentro-grey-walk.png`** (walk view, eye height, along the s2/s3 row). The stand panels are white, the lanterns alternate grey and white, and the brick walls, ceiling, beams and light strips are all grey. The only colour is an orange stand board in the aisle.
- **`espocentro-grey-top.png`** (top view, Quadretti tool, s5-b1 selected):
  - grey hall, floor slabs and background;
  - white stand outlines;
  - orange stand boards in s1 and s2 and in the aisle;
  - two blue main boards at the bottom corners next to the thin light WC door strips;
  - a cyan highlight on the selected board, with its distance label;
  - the legend swatches are blue and orange.
- **`espocentro-smoke-edit.png`** (wall editor). The selected wall has a dark grey band, square white endpoint handles and a round dark rotate handle. They are easy to tell apart from the round lanterns.
- **`espocentro-final-walk.png`.** The red warning cone, pole and disc stand out alone against the grey hall.
- The other existing smoke shots, such as `espocentro-smoke-overview.png` and `espocentro-final-top.png`, are in the same folder.

## Files changed
- `espocentro-3d/js/scene.js`
- `espocentro-3d/js/stands.js`
- `espocentro-3d/js/editor.js`
- `espocentro-3d/js/boards.js`
- `espocentro-3d/js/walk.js`
- `espocentro-3d/js/config.js`
- `espocentro-3d/index.html` (legend swatches only)
- `espocentro-3d/README.md`
- `espocentro-3d/tests/config.test.js`
- `espocentro-3d/tests/walk.test.js`
- `espocentro-3d/tests/smoke.mjs`
- `espocentro-3d/tests/palette.test.js` (new)
- `espocentro-3d/tests/scene.test.js` (new)
- `docs/superpowers/reports/2026-11-30-grayscale-wc-door-report.md` (this file)

## Concerns
- **Where to find Playwright.** In this container Playwright resolves through the global node tools. The RED run from a scratch copy needed `NODE_PATH=/opt/node-tools/node_modules`; the in-repo run works as documented.
- **The lettered face is chosen by material order.** It is BoxGeometry material index 4 (+z) on a group rotated by pi. The smoke raycast and the screenshot both confirm that "WC" faces the hall and is not mirrored.
- **Text antialiasing.** The canvas pixel check relies on Chromium antialiasing canvas text in greyscale, which is the default for a 2D canvas with an alpha channel. It passes: 0 coloured pixels across 380,928 sampled.
- **Blue reads lighter from above.** Under the top light the blue main boards look lighter, roughly sky blue. They are still clearly blue and distinct from the orange.
- **Old saved layouts load unchanged.** The WC change is CONFIG and scene only, and the saved layout format did not change.

# Espocentro Padiglione A 3D Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A single-page, offline-capable 3D model of Espocentro Padiglione A where the user walks around, freely moves stand walls and drags electrical boards with live distances.

**Architecture:** Pure-logic modules (config, geometry, state) written as classic scripts with a UMD tail (`window.EC` in the browser, `module.exports` in Node) so they open from `file://` and are tested with `node --test`. Rendering/UI modules (`scene`, `walk`, `editor`) use a vendored Three.js r149 build and are verified with Playwright screenshots. One mutable `state` object is the single source of truth; the scene is rebuilt from it.

**Tech Stack:** Three.js 0.149.0 (`build/three.min.js`, vendored from npm), vanilla JS, `node --test`, Playwright (pre-installed).

**Spec:** `docs/superpowers/specs/2026-11-30-espocentro-3d-padiglione-a-design.md`

## Global Constraints

- Everything lives in `espocentro-3d/`; no build step, no runtime network access (Three.js vendored).
- Units: metres. Hall 70 x 19.5 m, ceiling 6.5 m (unverified, only in `CONFIG.hall`).
- Long axis = X (0..70), short axis = Z (0..19.5). Plan "left" long side = `z = 0`; plan "top" = `x = 0`.
- Stand walls 2.5 m high. Snap step 0.1 m, togglable. Clearance warning threshold 1.2 m (in `CONFIG`).
- Three exits: two on `z = 0` near the corners (x about 4 and 66), one on `z = 19.5` near the bar (x about 57). Two WC with main boards in the right-side corners (`z = 19.5`, x about 2 and 68). All positions provisional, in `CONFIG`.
- Out of scope: pavilions B/C/F, upper gallery, cross-row rods, cable simulation.
- Walking mode is desktop only (pointer lock). Top view must work with touch.

## Review Focus

- Loading corrupt, empty or other-version JSON: must keep the current layout and show an error, never crash or half-apply.
- `localStorage` throwing (private window, `file://` restrictions): the app still works, save/load falls back to JSON file download/upload.
- Degenerate walls (zero length, after snapping or an endpoint drag onto the other): rejected or removed, no NaN in the scene.
- Walls or boards dragged outside the hall: clamped to hall bounds.
- A wall covering an exit, or a gap under 1.2 m between walls or a wall and the hall edge: warning shown, edit still allowed.

## File Structure

- `espocentro-3d/index.html` - page, toolbar, script tags.
- `espocentro-3d/vendor/three.min.js` - vendored Three.js r149.
- `espocentro-3d/js/config.js` - `EC.CONFIG`, `EC.initialLayout()`.
- `espocentro-3d/js/geometry.js` - snapping, clamping, distances, clearance, rods.
- `espocentro-3d/js/state.js` - layout (de)serialization and validation.
- `espocentro-3d/js/scene.js` - Three.js hall, stands, rods, boards from state.
- `espocentro-3d/js/walk.js` - first-person and top-view controls, collision.
- `espocentro-3d/js/editor.js` - picking/dragging tools, dimension labels, panels.
- `espocentro-3d/tests/*.test.js` - Node tests for config, geometry, state, collision.

Data shapes used by every task:
`Wall {id, standId, x1, z1, x2, z2}`, `Board {id, standId|null, kind: 'main'|'stand', x, z, rot, w, d, h}`, `Layout {version: 1, walls: Wall[], boards: Board[]}`, `Stand {id, row}`.

---

### Task 1: Config and initial layout

**Files:**
- Create: `espocentro-3d/js/config.js`, `espocentro-3d/tests/config.test.js`

**Interfaces:**
- Produces: `EC.CONFIG = {hall:{length:70,width:19.5,height:6.5}, wallHeight:2.5, snap:0.1, minGap:1.2, exits:[{id,x,z,width,side}], wcs:[{id,x,z}], bar:{x,z}, mainBoards:[Board], boardSize:{w:0.6,d:0.3,h:1.2}}`; `EC.initialLayout(): Layout` (9 stands in one row id `row1`, 4 walls each, centred on `z = 9.75`, pitch about 6.85 m along X, each about 3.9 m in X by 6.1 m in Z, plus the two main boards).

- [ ] **Step 1: Write failing tests** in `config.test.js`: `initialLayout()` has 9 distinct `standId`s, 36 walls, every wall endpoint inside the hall, no wall length 0, two boards with `kind:'main'`, exactly 3 exits (two with `z===0`, one with `z===19.5`), `CONFIG.hall` equals 70 / 19.5 / 6.5.
- [ ] **Step 2: Run** `node --test espocentro-3d/tests/config.test.js` - FAIL (module missing).
- [ ] **Step 3: Implement** `config.js` with the UMD tail `if (typeof module !== 'undefined') module.exports = EC; else window.EC = Object.assign(window.EC || {}, EC)`.
- [ ] **Step 4: Run** the test - PASS.
- [ ] **Step 5: Commit** `feat: add Padiglione A config and initial layout`.

### Task 2: Geometry core

**Files:**
- Create: `espocentro-3d/js/geometry.js`, `espocentro-3d/tests/geometry.test.js`

**Interfaces:**
- Consumes: `EC.CONFIG`.
- Produces: `snap(v:number, step:number, enabled:boolean): number`; `clampToHall(p:{x,z}, hall, margin=0): {x,z}`; `wallLength(w): number`; `isDegenerate(w, eps=0.05): boolean`; `distPointToSegment(p, a, b): number`; `boardDistances(board, walls, hall): {wall:number, hallEdge:number, nearestWallId:string|null}`; `clearanceWarnings(walls, exits, minGap): Warning[]` where `Warning = {kind:'gap'|'exit', x, z, value:number}`; `linkRods(walls): Rod[]` with `Rod = {fromStandId, toStandId, x1,z1,x2,z2}` linking consecutive stands (ordered by min X of their walls) of the same row via their nearest wall endpoints.

- [ ] **Step 1: Write failing tests**: `snap(1.234,0.1,true)===1.2`, disabled returns input; `clampToHall({x:-5,z:30},hall)` equals `{x:0,z:19.5}`; `isDegenerate` true for a wall of length 0.01; `distPointToSegment({x:0,z:1},{x:-1,z:0},{x:1,z:0})===1`; `boardDistances` returns hall-edge distance 2 for a board at z=2 with no walls; `clearanceWarnings` reports kind `'exit'` when a wall crosses the 3 m opening of an exit, and kind `'gap'` with value 1.0 for two parallel walls 1.0 m apart, none at 1.5 m; `linkRods` on `initialLayout().walls` returns 8 rods, each with endpoints equal to wall endpoints.
- [ ] **Step 2: Run** `node --test espocentro-3d/tests/geometry.test.js` - FAIL.
- [ ] **Step 3: Implement** the functions above; gap check compares only walls of different stands, using segment-to-segment distance.
- [ ] **Step 4: Run** - PASS.
- [ ] **Step 5: Commit** `feat: add geometry helpers`.

### Task 3: State serialization and validation

**Files:**
- Create: `espocentro-3d/js/state.js`, `espocentro-3d/tests/state.test.js`

**Interfaces:**
- Consumes: `EC.CONFIG`, `isDegenerate`, `clampToHall`.
- Produces: `serialize(layout): string`; `parseLayout(text:string): {ok:true, layout:Layout} | {ok:false, error:string}` (rejects non-JSON, wrong `version`, missing arrays, non-finite numbers; drops degenerate walls; clamps to hall); `saveLocal(layout, storage): {ok:boolean, error?:string}` and `loadLocal(storage): ReturnType<parseLayout>` where `storage` is injected (so tests pass a fake that throws).

- [ ] **Step 1: Write failing tests**: round-trip `parseLayout(serialize(L))` equals `L`; `parseLayout('')`, `'{'`, `'{"version":2}'`, and a layout with `x1:"a"` all return `ok:false`; a zero-length wall is dropped; a wall at x=-3 is clamped to 0; `saveLocal` with a storage whose `setItem` throws returns `{ok:false}` without throwing; `loadLocal` on empty storage returns `ok:false`.
- [ ] **Step 2: Run** `node --test espocentro-3d/tests/state.test.js` - FAIL.
- [ ] **Step 3: Implement**; storage key `espocentro-padiglione-a-v1`.
- [ ] **Step 4: Run** - PASS.
- [ ] **Step 5: Commit** `feat: add layout state save/load with validation`.

### Task 4: Static hall scene

**Files:**
- Create: `espocentro-3d/index.html`, `espocentro-3d/vendor/three.min.js`, `espocentro-3d/js/scene.js`, `espocentro-3d/tests/smoke.mjs`
- Run once: `npm pack three@0.149.0` in the scratchpad, copy `package/build/three.min.js` to `vendor/`.

**Interfaces:**
- Consumes: `EC.CONFIG`.
- Produces: `EC.createScene(canvas:HTMLCanvasElement): {scene, camera, renderer, root:{hall, stands, rods, boards}, render(): void}` building floor, four brick-pattern walls (procedural canvas texture), ceiling with light strips and exposed beams, exits (door gaps marked with green signs), WC and bar blocks at their `CONFIG` spots, lights. `window.EC.api` exposed for later tasks.

- [ ] **Step 1: Write `smoke.mjs`** (Playwright): open `index.html` via `file://`, wait for `window.EC.ready===true`, fail on any console error, screenshot to the scratchpad.
- [ ] **Step 2: Run** `node espocentro-3d/tests/smoke.mjs` - FAIL (no page).
- [ ] **Step 3: Implement** `index.html` with classic script tags in order (vendor, config, geometry, state, scene) and `scene.js`; set `EC.ready=true` after the first render.
- [ ] **Step 4: Run** smoke test, then read the screenshot and check hall proportions look like 70 x 19.5 m with three exits and two WC.
- [ ] **Step 5: Commit** `feat: render empty Padiglione A hall`.

### Task 5: Stands, walls and rods rendering

**Files:**
- Modify: `espocentro-3d/js/scene.js`; Create: `espocentro-3d/js/stands.js`
- Test: `espocentro-3d/tests/smoke.mjs` (extend)

**Interfaces:**
- Consumes: `Layout`, `linkRods`.
- Produces: `EC.state = {layout:Layout, snapOn:boolean, selection:{type,id}|null}`; `EC.rebuild(): void` clears and recreates wall meshes (white panels 2.5 m high, 0.05 m thick, uniquely tagged `userData.wallId`), rod meshes at y = 2.5 (thin cylinders) and decorative lanterns on each stand.

- [ ] **Step 1: Extend smoke test**: after load, `EC.state.layout.walls.length===36` and scene contains 36 wall meshes and 8 rod meshes.
- [ ] **Step 2: Run** - FAIL.
- [ ] **Step 3: Implement** `rebuild()` and call it after load.
- [ ] **Step 4: Run**, check screenshot shows nine white-walled stands joined by rods.
- [ ] **Step 5: Commit** `feat: render stands and cable rods`.

### Task 6: Navigation (walk and top view)

**Files:**
- Create: `espocentro-3d/js/walk.js`, `espocentro-3d/tests/walk.test.js`

**Interfaces:**
- Consumes: `Layout`, `CONFIG.hall`.
- Produces: `moveWithCollision(pos:{x,z}, delta:{x,z}, walls, hall, radius=0.3): {x,z}` (pure; slides along walls, never enters a wall or leaves the hall); `EC.setMode('walk'|'top')`; walk = pointer lock, WASD/arrows, eye height 1.7 m; top = orthographic-style overhead with pan (drag) and zoom (wheel/pinch) that works with touch.

- [ ] **Step 1: Write failing tests**: moving 1 m into a wall from 0.5 m away stops at `distance >= 0.3`; moving diagonally along a wall keeps the parallel component; moving past `x=70` is clamped to `70-0.3`.
- [ ] **Step 2: Run** `node --test espocentro-3d/tests/walk.test.js` - FAIL.
- [ ] **Step 3: Implement** collision, then controls; toolbar buttons "Cammina" / "Dall'alto"; walk starts at the left-bottom exit.
- [ ] **Step 4: Run** tests - PASS; smoke test switches both modes without console errors.
- [ ] **Step 5: Commit** `feat: add walk and top navigation`.

### Task 7: Wall editor

**Files:**
- Create: `espocentro-3d/js/editor.js`
- Modify: `espocentro-3d/index.html` (toolbar), `espocentro-3d/tests/smoke.mjs`

**Interfaces:**
- Consumes: `snap`, `clampToHall`, `isDegenerate`, `EC.rebuild`.
- Produces: tool "Pareti" in top view: click selects a wall; dragging the body moves it, dragging an endpoint handle stretches it, a rotate handle (or `R` key) rotates by 15 degrees, `Canc` deletes, "Aggiungi parete" adds a 3 m wall at the view centre. Every edit snaps (if on), clamps, rejects a result that is degenerate (restores previous), then calls `rebuild()` and `refreshWarnings()`. Exposes `EC.editor.moveWall(id, dx, dz)`, `stretchWall(id, endpoint:1|2, x, z)`, `rotateWall(id, deg)`, `deleteWall(id)`, `addWall(standId, x, z)` for programmatic use and tests.

- [ ] **Step 1: Extend smoke test** using the `EC.editor.*` API: `moveWall` by (100,100) leaves the wall inside the hall; `stretchWall` onto the other endpoint is rejected (wall count and length unchanged); `deleteWall` removes one wall; `addWall` adds one with length 3.
- [ ] **Step 2: Run** - FAIL.
- [ ] **Step 3: Implement** picking (raycast on the floor plane in top view) and handles.
- [ ] **Step 4: Run** - PASS, then drive a drag with Playwright mouse events and confirm the wall moved.
- [ ] **Step 5: Commit** `feat: add wall editing tool`.

### Task 8: Electrical boards and distances

**Files:**
- Modify: `espocentro-3d/js/editor.js`, `espocentro-3d/js/scene.js`, `espocentro-3d/index.html`
- Test: `espocentro-3d/tests/smoke.mjs` (extend)

**Interfaces:**
- Consumes: `boardDistances`, `Board`.
- Produces: tool "Quadretti": main boards (`kind:'main'`) are drawn in a different colour, fixed unless "sblocca" is ticked; stand boards (`kind:'stand'`, `CONFIG.boardSize`) are added with "Aggiungi quadretto" to the selected stand, dragged on the floor, rotated 90 degrees with `R`. A floating label shows distance to the nearest wall and hall edge in metres (2 decimals) while dragging and while selected. Panel to edit selected board `w,d,h`. API: `EC.editor.addBoard(standId,x,z)`, `moveBoard(id,x,z)`, `deleteBoard(id)`, `setBoardSize(id,w,d,h)`.

- [ ] **Step 1: Extend smoke test**: `addBoard('s1',5,5)` increases boards from 2 to 3; `moveBoard` to (-9,99) clamps inside the hall; main boards refuse `moveBoard` while locked; the label text for a board 2 m from the hall edge reads `2.00 m`.
- [ ] **Step 2: Run** - FAIL.
- [ ] **Step 3: Implement** boards, label (HTML overlay positioned from projected coordinates) and panel.
- [ ] **Step 4: Run** - PASS; screenshot with several boards and the label visible.
- [ ] **Step 5: Commit** `feat: add draggable electrical boards with distances`.

### Task 9: Warnings, save/load UI and final check

**Files:**
- Modify: `espocentro-3d/js/editor.js`, `espocentro-3d/index.html`, `espocentro-3d/tests/smoke.mjs`
- Create: `espocentro-3d/README.md` (how to open, controls, where the provisional values are, how to correct measures)

**Interfaces:**
- Consumes: `clearanceWarnings`, `serialize`, `parseLayout`, `saveLocal`, `loadLocal`.
- Produces: `EC.refreshWarnings()` draws red markers in the scene at each warning and lists them in a panel ("Uscita bloccata", "Passaggio < 1,2 m"); buttons Salva (localStorage, falling back to a downloaded `.json`), Carica (localStorage or file picker), Ripristina pianta; each action shows a status message; a failed load shows the error and leaves the layout untouched; "Snap" checkbox; the layout autosaves silently.

- [ ] **Step 1: Extend smoke test**: moving a wall across an exit yields one `exit` warning; a load of the text `{bad` shows an error message and `EC.state.layout` is unchanged; with `localStorage` replaced by a throwing stub, Save does not throw and triggers a download.
- [ ] **Step 2: Run** - FAIL.
- [ ] **Step 3: Implement** panels and wiring.
- [ ] **Step 4: Run** all tests: `node --test espocentro-3d/tests/ && node espocentro-3d/tests/smoke.mjs` - PASS. Take a final top and walk screenshot.
- [ ] **Step 5: Commit** `feat: add warnings, save/load and readme`, then push the branch.

---

## Self-Review

- **Spec coverage:** hall size and config (T1), brick walls and photo look (T4), stands 2.5 m and rods (T5), walk and top view (T6), free wall editing (T7), draggable boards with distances and per-stand sets and two main boards (T8), save/load and exit warnings and 1.2 m threshold (T9), three exits (T1, T9). B/C/F, gallery and cross-row rods are excluded as in the spec.
- **Deviation from spec, my call:** the spec said "un unico file HTML"; browsers block ES modules on `file://`, so the page is one HTML plus classic script files and a vendored Three.js. It still opens by double-click, offline.
- **Types:** `Wall`, `Board`, `Layout`, `Stand` and the function names are defined once above and reused unchanged in every task.
- **Review Focus:** corrupt load (T3, T9), throwing storage (T3, T9), degenerate walls (T3, T7), out-of-hall clamping (T3, T7, T8), blocked exit and narrow gap (T2, T9).

# Report: power network with cables (Espocentro 3D, Padiglione A)

Date: 2026-11-30. Branch `claude/pensive-wozniak-pgi5nh`. One commit, "feat: add power network with cables". It was not pushed.

Request, translated from Italian: "make the main boards power sources and the smaller stand boards sub-sources that only work when connected to the main board; for cable connections take inspiration from Electrician Simulator". Then: "one cable is enough", meaning one cable per connection, with no separate phase, neutral and earth wires.

The binding design is the spec section "Aggiunte richieste dopo la prima consegna", plus the design given in the brief. The roles were TDD (tests first, RED then GREEN) and E2E (real mouse drags in Chromium).

## What changed

### Data and rules
- **`config.js`.** New `CONFIG.ports = {main: {outputs: 4, inputs: 0}, stand: {outputs: 3, inputs: 1}}`. The header documents `Cable = {id, fromBoardId, fromPort, toBoardId, toPort}` and the optional `layout.cables`.
  - The layout stays `version: 1`.
  - `initialLayout()` has no `cables` key. Existing tests pin its keys, and the stand boards start with no cables anyway.
- **New `js/power.js`.** A UMD module, testable in Node, with these functions. None of them mutates its input.
  - `computePower(layout)` returns `{powered, feeder, liveCables}`.
    - It runs a breadth-first search from every main board, in layout order, following cables from output to input.
    - A cable is live when its source board is powered. Cycles are safe.
    - A main board feeds itself: `feeder[m] = m`.
  - `cableLength(layout, cable)` is the plan distance between the two board centres, rounded to 2 decimals. It returns `null` when a board is missing.
  - `addCable(layout, from, to, opts?)` uses the first free output of the source and the free input of the target. `opts.fromPort` / `opts.toPort` can force the ports. Ids are `c<n>` and unique.
    - Italian errors: `Quadro già alimentato da un altro cavo`, `Il quadro principale non ha ingressi`, `Nessuna uscita libera`, `Non si può collegare un quadro con se stesso`, `Uscita già occupata`, `Uscita non valida`, `Ingresso non valido`, `Quadro sconosciuto: <id>`.
    - Loops of stand boards are allowed; they simply stay off.
  - `removeCable` removes one cable.
  - `removeBoardCables` removes every cable to or from a board. A layout without cables comes back unchanged, with no `cables` key added.
  - `sanitizeCables(boards, cables)` keeps only the cables that obey the rules. When a port is reused, the first cable wins.
  - `powerText` and `cableText` produce the panel strings.
  - `POWER_COLORS` holds the cable, LED and neutral overlay colours.
- **`state.js`.**
  - `serialize` writes `cables` only when the layout has the array.
  - **Rejected input.** `parseLayout` rejects the whole document when:
    - `cables` is present but not an array;
    - an element is not an object;
    - `id`, `fromBoardId` or `toBoardId` is not a non-empty string;
    - a port is not an integer (`'0'`, `0.5`, `Infinity` and `1e999` are all rejected);
    - two cables share an id.
  - **Dropped silently** (through `sanitizeCables`): a cable to an unknown board, a self-loop, a main-board target, a port out of range or negative, or a port used twice.
  - Unknown cable fields are stripped. A document without cables gives a layout without a `cables` key, so old files load unchanged.
  - Save, autosave, Scarica and Carica keep the cables, because they all go through serialize and parse.
- **`boards.js` core `remove`.** Deleting a board also deletes its cables, and the boards fed through it switch off. `move`, `rotate`, `setSize` and `reassignStand` keep the cables, because the cable ends are derived from the board centres.

### Rendering (`scene.js`, `stands.js`)
- **New group.** `root.cables` is a new group, cleared and rebuilt by `EC.rebuild()`.
- **Cables.** Each cable is a `CylinderGeometry` tube with a radius of 0.02 m, lying on the floor (centre y = 0.04) in a straight line between the two board centres. There are no vertical stubs.
  - It is tagged `userData {kind: 'cable', cableId, live}`.
  - A live cable is bright yellow `0xffd21a` with emissive `0xd4aa00`. A dead cable is dark red-brown `0x5c2a1a`.
  - In the top view the tubes are widened to at least 3 px in `scene.onBeforeRender`. Without this, a 4 cm tube at the fitted zoom (about 18 px/m) would be under 1 px wide. In the walk view they keep their true 2 cm radius.
- **LEDs.** Each board gets a sphere of radius 0.06 m on its top, tagged `userData {kind: 'boardLed', boardId, powered}`. It is a sibling of the board box in `root.boards`, not a child, so the grayscale exemption really applies to it. The LED is green `0x2ee04a` (emissive `0x22c03c`) when the board is powered, and dark grey `0x3a3a3a` with no emissive when it is not.
- **No leaks.** Geometries and materials are made per rebuild and disposed by `clearGroup`.

### UI: the "Cavi" tool (`power.js`, `EC.initCables`; `index.html`)
- **Toolbar and exclusion.** A new toolbar button, `[data-tool="cables"]` "Cavi", shown only in the top view. The three tools exclude each other:
  - `setCablesActive(true)` turns off "Pareti" and "Quadretti";
  - `editor.setActive(true)` and `setBoardsActive(true)` each gained one line that turns "Cavi" off.
- **Drawing a cable.** Press on a board, drag, and release on another board. A grey rubber band, `cableRubber`, follows the pointer.
  - An invalid drop shows the Italian error in `#cable-status` (via `textContent`).
  - Releasing on empty floor shows "Rilascia il cavo su un quadretto".
  - Releasing on the source board cancels silently.
  - Board picking uses the same raycast plus pixel tolerance as Quadretti, and works on locked main boards, because the lock only concerns moving them.
- **Selecting and deleting a cable.**
  - A click within 8 px of a cable's line on screen selects it. It gets a dark grey halo, `cableHighlight`, drawn under the yellow line.
  - Canc / Delete removes it, and so does Backspace outside inputs.
  - "Elimina cavo" (`#delete-cable`) does the same for touch.
  - Esc cancels a drag.
- **Input conventions.** Pointer events go through window capture-phase handlers, like the editor and boards tools:
  - a cable drag never pans the top view;
  - a second finger is ignored;
  - keys are ignored while typing in an input and mid-drag;
  - `ec:modechange` cancels a drag;
  - `initCables` registers only once.
- **Lists.** `#cable-list` shows one line per cable, `main-2 → s9-b1: 10,18 m`, and a click on a line selects that cable. `#power-list` shows one line per board, such as `s9-b1: Alimentato da main-2`, `s7-b1: Non alimentato` or `main-1: Fonte (quadro principale)`.
  - The lists refresh after every edit. They also refresh when the layout is replaced by a load or reset.
  - `files.js` now also clears the cable selection on a load or reset.
- **Quadretti panel.** It gained `#board-power`, which shows the same state text for the selected board.
- **Programmatic API.** `EC.editor.addCable(from, to)` returns an id or `null`, with the error shown in the status line. `EC.editor.removeCable(id)` returns a boolean. There are also `selectCable`, `isCablesActive` and `setCablesActive`. `EC.power.compute()` returns `computePower(EC.state.layout)`, and the pure functions are available as `EC.powerCore`.

### Warnings (`warnings.js`)
- **`powerWarnings(layout)`.** A new function that returns `[{kind: 'unpowered', boardId, blocking: false}]` for each stand board that is not powered. The `warningText` for these is `Quadretto non alimentato: <id>`.
- **Panel.** `refreshWarnings` lists these lines after the blocking ones.
  - They use the class `info` and a neutral `#d6d6d6`, not the red of blocking warnings.
  - They get no marker and are not counted in `#warnings-count`.
  - "Nessun avviso" appears only when there are no lines of either kind.
- **Unchanged.** The `displayWarnings` signature and the return value of `refreshWarnings` (the blocking list) are as before.
- **Initial layout.** It has no stand boards, so it still gives zero lines.

### Docs
- **README.** A new section, "Rete elettrica", covering:
  - fonti and sottofonti;
  - how to connect, and the ports;
  - the LEDs and the cable colours;
  - what switches off when a cable is removed;
  - lengths, saving, and the warning line;
  - limits: straight cable, no separate wires, plan length only.

  There is also a new `ports` row in the config table and a note in "Avvisi".
- **Header comments.** Updated in `config.js`, `state.js`, `scene.js`, `stands.js`, `boards.js`, `editor.js`, `warnings.js` and `smoke.mjs`.

## RED / GREEN evidence

### RED: unit tests written first
Command: `node --test espocentro-3d/tests/*.test.js`. At this point the tests existed, and `power.js`, `CONFIG.ports` and the state/board/warning changes did not.

```
not ok 27 - remove deletes the cables of the board; the downstream board switches off
not ok 28 - moving, rotating, resizing and re-assigning a board keep its cables
not ok 8 - espocentro-3d/tests/power.test.js            (module not found)
not ok 194 - cables: round trip keeps them; a layout without cables stays without the key
not ok 195 - cables: corrupt cables are dropped silently on load (first one wins)
  error: "Cannot read properties of undefined (reading 'map')"
not ok 196 - cables: malformed cables reject the whole document
not ok 197 - cables: an empty cables array survives the round trip
not ok 228 - powerWarnings lists every unpowered stand board (informational)
# tests 228
# pass 220
# fail 8
```

### RED: smoke test with the new `checkCables` against the old code
Command: `SMOKE_OUT_DIR=<scratchpad>/power/red-shots node espocentro-3d/tests/smoke.mjs` (exit 1).

```
SMOKE FAIL: EC.editor cable API missing (addCable, removeCable, selectCable, isCablesActive, setCablesActive)
SMOKE FAIL: EC.power.compute is not a function
SMOKE FAIL: missing cable UI elements: #toolbar [data-tool="cables"], #cables-panel, #delete-cable, #cable-status, #cable-list, #power-list, #board-power
```

### Fixing the smoke test itself
While going GREEN, the first runs failed in the test, not in the app:
- **First run.** The mouse drag started at `main-1`, in the bottom-left corner. By then the bottom-left side panel had grown with the new warning lines and covered that board. I moved the scenario to the right half of the plan: `main-2`, with boards in s9, s8 and s7.
- **Second run.** The top view was still zoomed from the boards check. I added the second "Dall'alto" click that gives the fitted view, as `checkBoards` already does.

The application was not changed for either fix.

### GREEN
Command: `node --test espocentro-3d/tests/*.test.js`

```
# tests 252
# pass 252
# fail 0
```

Command: `SMOKE_OUT_DIR=<scratchpad>/power/shots node espocentro-3d/tests/smoke.mjs` (exit 0)

```
boards: 10 boards, memory {"g":99,"t":5} stable over 5 rebuilds
cables top view: .../espocentro-cables-top.png
cables: 2 cables, 5 LEDs, memory {"g":97,"t":5} stable over 5 rebuilds
cables walk view: .../espocentro-cables-walk.png
grayscale: 330 non-board objects, 5 canvas textures, 380928 pixels checked; skipped {"board":6,"boardLed":6,"cable":1,"boardOverlay":1,"warningsOverlay":0}; boards {"main":2,"stand":4}
SMOKE OK
```

## Tests added
- **New `tests/power.test.js` (25 tests):**
  - `CONFIG.ports`;
  - main boards always powered;
  - the chain main -> s1 -> s2, with the feeder;
  - an unconnected board;
  - a cycle of two stand boards with no main board stays off;
  - two main boards each feeding a branch;
  - a dead cable;
  - removing a cable switches off everything downstream, and removing a middle cable keeps the upstream board on;
  - unknown boards and an empty layout;
  - `cableLength`;
  - auto-assigned ports, unique ids, reuse of a freed port, forced ports;
  - the rules: self-loop, a second cable into the same input, the same output used twice, a main-board target, no free output (on stand and main boards), loops allowed, unknown boards and bad arguments;
  - `removeCable` and `removeBoardCables`;
  - non-mutation (boards shared, cables copied);
  - the colours;
  - `powerText` and `cableText`.
- **`tests/state.test.js` (+4):**
  - round trip, plus `saveLocal`/`loadLocal` and stripping of unknown fields;
  - no `cables` key when the input has none;
  - twelve corrupt cables, of which only the two valid ones survive;
  - thirteen malformed documents, all rejected;
  - an empty `cables` array survives.
- **`tests/boards.test.js` (+2).** `remove` drops the board's cables and the downstream board switches off, with the input not mutated and no `cables` key added to a layout that had none. `move`, `reassignStand`, `rotate` and `setSize` keep the cables.
- **`tests/warnings.test.js` (+1).** `powerWarnings` and the text `Quadretto non alimentato: s1-b2`. The initial layout gives none.
- **`tests/smoke.mjs`.** A new `checkCables`:
  - **Tool switching.** "Cavi" is visible only in the top view, and is exclusive with Pareti and Quadretti in both directions. Calling `initCables` twice returns the same editor.
  - **Before any cable.** Three stand boards have dark LEDs and the main boards have green ones. The LED sits on the board top. Three "Quadretto non alimentato" lines appear, with count 0, no markers and no red style.
  - **First real mouse drag, main-2 -> A.**
    - The rubber band is visible and grey mid-drag, and the view does not pan.
    - The cable is created with ports 0 -> 0.
    - A's LED colour and emissive turn green.
    - The cable mesh is yellow with emissive, has a radius of about 2 cm and lies on the floor.
    - The cable list and power list texts are right, and A leaves the warnings.
  - **Invalid drags.**
    - B -> main-2 is refused with "Il quadro principale non ha ingressi" (`textContent` only).
    - A drop on empty floor gives an error.
    - A second cable into A gives "Quadro già alimentato da un altro cavo".
  - **Real drag A -> B (the chain).** It powers B ("Alimentato da main-2", LED green). C stays unpowered and listed.
  - **Quadretti panel.** `#board-power` reads "Alimentato da main-2" for B and "Non alimentato" for C, and clicking "Cavi" switches Quadretti off.
  - **Leak check.** 5 rebuilds with cables leave GPU memory stable, and the cable and LED counts match the layout.
  - **Select and delete.**
    - A real click 2 px off the cable line selects it, with a visible grey halo that is not tagged `cable`.
    - Backspace typed in an input does not delete it; Delete does.
    - A's and B's LEDs turn off, and the A -> B cable becomes dark red-brown. B is listed as unpowered.
    - "Elimina cavo" deletes the other cable and is disabled with nothing selected.
  - **API.**
    - `addCable` and `removeCable`, including a self-loop returning `null` and an unknown id returning `false`.
    - The serialize/parse round trip.
    - `deleteBoard(A)` removes its cables and switches B off.
    - The autosave holds the cables.
    - The cables panel is hidden in walk mode.
  - **Cleanup.** The tool is switched off and the layout reset.
- **Grayscale check.**
  - `SKIP` now also lists `boardLed` and `cable`, and nothing else is new.
  - The check's scene now holds one live cable (`main-1` -> an s1 board) with lit LEDs, so the exemption is exercised: `skipped {"boardLed":6,"cable":1}`.
  - The cable overlay (rubber band and halo) is not exempt and passes as grey.

## Screenshots
Saved in `/tmp/claude-0/-home-user-everything-claude-code/c39c0118-6b23-5704-a7e5-cb40a6cfc6e1/scratchpad/power/shots/`, not committed:
- **`espocentro-cables-top.png`** (top view, fitted, Cavi on):
  - **Plan.** The grey hall with the 9 white stand outlines and the two blue main boards in the bottom corners.
  - **Cables.** A bright yellow line runs diagonally from `main-2` (bottom right) to the orange board in s9. A second yellow line runs straight from s9-b1 to s8-b1 (it crosses the s9/s8 walls, as documented).
  - **Unpowered board.** The orange board in s7 has no cable.
  - **Cables panel (top right).** The list "main-2 → s9-b1: 10,18 m" and "s9-b1 → s8-b1: 6,80 m". The Quadri list reads "main-1/main-2: Fonte (quadro principale)", "s9-b1: Alimentato da main-2", "s8-b1: Alimentato da main-2", and "s7-b1: Non alimentato" (dimmed).
  - **Avvisi panel.** "Avvisi (0)" with a neutral grey line "Quadretto non alimentato: s7-b1".
  - **LED size.** The LEDs are too small to tell apart at this zoom: about 2 px.
- **`espocentro-cables-walk.png`** (walk view, eye height, near the bar):
  - the blue main board `main-2` against the grey brick wall, next to the WC door;
  - a small bright green LED on the board's top;
  - a bright yellow cable leaving the board's foot and running along the concrete floor towards the viewer and down out of the frame, towards s8;
  - the grey bar block on the right.

  Everything else is grey.
- **Earlier screenshots.** `espocentro-grey-top.png` now also shows the live cable `main-1` -> s1 in the grayscale scene. The other earlier screenshots are unchanged.

## Decisions and deviations
- **Text for main boards (deviation).** The spec names only "Alimentato da <main id>" and "Non alimentato". For main boards, the power list and `#board-power` show "Fonte (quadro principale)", because "Alimentato da main-1" for main-1 itself would read oddly. `computePower` still gives `feeder[main] = main`, as specified.
- **`cables` stays optional in memory as well as in files.** The key is absent unless the layout had it, so `initialLayout()` and old layouts keep their exact shape (tests pin the keys). `addCable` creates the array.
- **Cable rules live in `power.js`.** `state.js` calls `sanitizeCables` at load, so the rules exist in one place only. In the browser `state.js` reads `EC.powerCore` at call time. If a document with cables were parsed while `power.js` was missing, the parse fails cleanly instead of keeping unchecked cables. `index.html` loads `power.js` right after `state.js`.
- **Wider cables in the top view.** Cables are widened to 3 px from above so they can be read. They return to their real size in the walk view.
- **Overlays.**
  - The selected-cable halo is a dark band under the cable, depth-tested at y = 0.015, so the yellow line stays visible on top.
  - The rubber band is drawn on top (no depth test).
  - Both are neutral `0x262626`, live in the `cableOverlay` group, and are not tagged `cable`.
- **Drops that are not errors.** A drop on the source board cancels silently. A plain click on a board in the Cavi tool does nothing.

## Files
- `espocentro-3d/js/power.js` (new)
- `espocentro-3d/tests/power.test.js` (new)
- `espocentro-3d/js/config.js`, `espocentro-3d/js/state.js`, `espocentro-3d/js/boards.js`, `espocentro-3d/js/editor.js`, `espocentro-3d/js/files.js`, `espocentro-3d/js/scene.js`, `espocentro-3d/js/stands.js`, `espocentro-3d/js/warnings.js`
- `espocentro-3d/index.html`, `espocentro-3d/README.md`
- `espocentro-3d/tests/state.test.js`, `espocentro-3d/tests/boards.test.js`, `espocentro-3d/tests/warnings.test.js`, `espocentro-3d/tests/smoke.mjs`
- `docs/superpowers/reports/2026-11-30-power-network-report.md` (this file)

## Concerns
- **Cables cross walls.** A straight cable between centres passes through stand walls, and in the walk view a cable to a board inside a closed stand disappears under the panels. This is the scope the user accepted ("linea retta"; intermediate points and routing along the rods are out of scope).
- **Hard-to-see parts in the fitted top view.** The LEDs are only about 2 px wide there, and the cable still ends at the board centre, hidden under the board box. Zooming in makes them readable.
- **The side panel covers the bottom-left corner.** As the warnings list grows (one line per unpowered board), the bottom-left side panel covers the `main-1` corner of the plan in the fitted top view. The view can be panned. The smoke test now works in the right half for that reason.
- **The Cavi panel shares the top-right space** with the plan. With many cables its lists grow; it is capped at the viewport height and scrolls.

# Report: wall-joints review fixes (Espocentro 3D, Padiglione A)

Date: 2026-11-30. Branch `claude/pensive-wozniak-pgi5nh`, on top of 69dd96e. One commit, "fix: joint hit sizing, legacy autosave migration and review minors". It was not pushed. I worked test-first, RED then GREEN, following the tdd-guide role. The power-network files were not touched.

## What changed

### IMPORTANT 1: joint hit sizing and tap fallback (`js/editor.js`)
- **Pure sizing helper `editorCore.jointSizePx(wallPx)`.** It returns `{hit, r, cand}`.
  - `hit = clamp(0.25 * wallPx, 6, 15)`. A NaN or a value ≤ 0 gives 6.
  - `r` (the joint node's drawn scale) and `cand` (the hollow square's drawn scale) scale from 13 and 18 by `hit / 15`.
- **`editorCore.shortestWallAt(layout, x, z)`.** It returns the length of the shortest wall with an endpoint at (x, z), or `Infinity` when there is none.
- **Markers.** Every joint marker and candidate marker now stores the shortest adjacent wall length. Each frame it is scaled by `jointSizePx(len * ppm)`.
- **Hit radius.** `jointScreenPositions()` now also returns `hit` for each joint. `jointAt` grabs a joint only when the press is inside that joint's own capped radius.
- **Tap fallback.** A `pointerup` on a joint that did not move selects `pickAt(...)`. If `pickAt` finds nothing, it selects the joint's first wall. A tap is therefore never a dead input.
  - This logic uses `drag.joint`, which settles MINOR 1: the field is now used, not removed.
  - It does not run on `pointercancel`.
- **Desktop.** At desktop fit zoom (about 18 px/m) the radius stays 15 px, so the earlier desktop behaviour is unchanged.

### IMPORTANT 2: legacy migration (`js/state.js`, `js/files.js`)
- **`migrateLegacyJoints(layout)` (new, in `state.js`)** returns `{layout, joints}`.
  - **When it runs.** Only when no wall has `j1` or `j2`. Any joint at all, including a partial set, means the layout is returned unchanged (the same object).
  - **Clusters.** Endpoints of walls of the same stand that lie within 0.05 m of each other (transitively) form one cluster. Each cluster gets the id `j-<stand>-<n>`, numbered in wall order and skipping ids already in use.
  - **Validation.** The existing `normaliseJoints` then checks every cluster. A cluster with points farther apart, with both ends of one wall, or that would make a wall degenerate is skipped as a whole.
  - **Ids.** For a stripped `initialLayout()` the result equals `initialLayout()` exactly, ids included.
  - **Where it runs.** It is not called from `parseLayout`. Otherwise `saveLocal` and autosave would silently re-join walls the user had unlinked with Scollega.
- **`files.js`.** All three load paths run the migration: boot autosave restore, Carica (`load`) and Carica da file (`loadText`).
  - **Carica paths.** They append the status line to their usual message, for example "Pianta salvata caricata. Angoli degli stand ricollegati (36 punti d'incontro)."
  - **Boot.** The note is kept pending and shown by the first `EC.onLayoutChanged`. That function otherwise clears `#status`, which happens on the boot `refreshWarnings`. The same call triggers the autosave that stores the joints.
- **New helper `jointsRestoredText(n)`** produces the status text, with the singular form for 1.
- **No version bump.**

### Minors
1. `drag.joint` is now used by the tap fallback.
2. `linkCandidates` now uses `<= t + 1e-9`, the same test as `link`, `autoLink` and `dropLink`.
3. I dropped `z` from `CONFIG.wcs`. Nothing read `wc.z` except `config.test.js`: `wcDoorRect` uses `hall.width`, and the main boards keep their own `z`. The changes:
   - the doc comment in `config.js`;
   - the README table row;
   - `config.test.js`: the "main board within 4 m" check now uses `hall.width`, and the `deepEqual` no longer has `z`.
4. README (Italian):
   - to rotate a single wall, use Scollega first, otherwise the linked neighbours stretch to follow;
   - joined walls never raise a "Passaggio" warning, even between different stands (in both the joints section and the Avvisi section);
   - the joint markers shrink on small screens, and a tap on a joint selects a wall;
   - the "old saves load without joints" text is replaced with a description of the one-time migration.
5. `index.html`: the Pareti hint is now "Trascina pareti e maniglie; quadrato vuoto = collegabile". The drop-to-link detail was already in the README.

## RED / GREEN evidence
### RED, unit tests
I wrote the new `tests/joints-fix.test.js` and changed `config.test.js` before any code change.

Command: `node --test espocentro-3d/tests/*.test.js`
```
not ok 35 - WCs are doors in the z=19.5 wall: id and x only (no dead z), size in CONFIG.wcDoor
not ok 105 - jointSizePx: 15 px hit (13 drawn) on long walls, a quarter of the wall on short ones, never under 6 px
not ok 106 - shortestWallAt: ...
not ok 107 - linkCandidates accepts endpoints exactly LINK_TOL apart, like link does
not ok 108..115 - migrateLegacyJoints: ... (8 tests)
not ok 116 - jointsRestoredText: the Italian status line of the migration
# tests 264  # pass 251  # fail 13
```

### RED, smoke test
I added `checkPhoneJoints` and `checkLegacyJoints` before any code change.

Command: `SMOKE_OUT_DIR=<scratch>/red-shots node espocentro-3d/tests/smoke.mjs` (exit 1)
```
phone joints: 5.27 px/m, 3.9 m wall = 20.6 px, joint hit undefined px; mid click -> null, drag moved the joint 2.42 m
SMOKE FAIL: phone: a click on the middle of s5-w1 selected null
SMOKE FAIL: phone: a click on joint j-s6-1 selected null (expected s6-w1 or s6-w4)
SMOKE FAIL: phone: joint hit radius undefined px is not capped (6..15)
SMOKE FAIL: legacy autosave restored with 0 joints, expected 36
SMOKE FAIL: legacy autosave restore: status ""
SMOKE FAIL: the autosave after the migration carries 0 walls with joints, expected 36
SMOKE FAIL: migrated corners are not joined: stretching s1-w1 left s1-w2 behind
SMOKE FAIL: second boot of the migrated autosave: status "", 0 joints
SMOKE FAIL: loadText of a legacy file: {"ok":true,"status":"Pianta caricata dal file."}, 0 joints
SMOKE FAIL: Carica of a legacy save: {"ok":true,"status":"Pianta salvata caricata."}, 0 joints
```
All the other existing smoke checks passed in that run.

### GREEN
Command: `node --test espocentro-3d/tests/*.test.js` gives `# tests 264 # pass 264 # fail 0`.

Command: `SMOKE_OUT_DIR=<scratch>/green-shots node espocentro-3d/tests/smoke.mjs` (exit 0)
```
joint drag: j-s4-2 {"x":30.099999999999998,"z":6.7} -> {"x":31.1,"z":5.9}, selection null
endpoint drop: s10-w1.e2 -> {"x":26.2,"z":6.7} joint j-s4-1 (3 members), status "Collegato a s4-w1: punto d'incontro di 3 estremità"
phone joints: 5.27 px/m, 3.9 m wall = 20.6 px, joint hit 6 px; mid click -> {"type":"wall","id":"s6-w1"}, drag moved the joint 2.42 m
legacy joints: boot "Angoli degli stand ricollegati (36 punti d'incontro)", autosave 36 linked walls; Carica: "Pianta salvata caricata. Angoli degli stand ricollegati (36 punti d'incontro)."
SMOKE OK
```
On the "phone joints" line, the `mid click ->` value is the last selection, made after the joint click. The middle-of-wall click selecting `s5-w1` is asserted separately, and it passed.

## Tests added
- **`tests/joints-fix.test.js` (13 tests):**
  - `jointSizePx`: long walls, the mid range, the phone case, bad input;
  - `shortestWallAt`;
  - a link candidate at exactly 0.3 m;
  - migration:
    - a legacy initial layout gets 36 joints, equal to `initialLayout()`;
    - walls of different stands are never joined (an s2 wall on an s1 corner, an s3 wall on an s4 corner);
    - endpoints 0.04 m apart are joined and 0.07 m apart are not;
    - a layout with joints, or with a partial set, is not touched;
    - a stand whose walls do not touch gets no joints;
    - a cluster that would degenerate a wall is skipped whole;
    - ids are unique and a second run does nothing;
    - the result round-trips through `parseLayout`, and `parseLayout` itself adds no joints;
  - the status text.
- **`tests/smoke.mjs`:**
  - `checkPhoneJoints`, at 390x800 in top view with Pareti on. It asserts the view is phone-like and that each click point is on the canvas. A click on the middle of `s5-w1` selects it and nothing moves. A click on joint `j-s6-1` selects `s6-w1` or `s6-w4`, the layout is unchanged, and the hit radius is between 6 and 15 px. Dragging joint `j-s7-1` moves both walls.
  - `checkLegacyJoints`:
    - a boot restore of a legacy autosave gives 36 joints and the status line, and the next autosave stores the joints;
    - a stretch carries the neighbouring wall along;
    - a reload is silent and keeps the joints;
    - `loadText` and Carica of a legacy save both migrate and show the line;
    - Carica of a layout with joints does not mention the migration.

## Files
- `espocentro-3d/js/editor.js`
- `espocentro-3d/js/state.js`
- `espocentro-3d/js/files.js`
- `espocentro-3d/js/config.js`
- `espocentro-3d/index.html`
- `espocentro-3d/README.md`
- `espocentro-3d/tests/joints-fix.test.js` (new)
- `espocentro-3d/tests/config.test.js`
- `espocentro-3d/tests/smoke.mjs`
- this report

## Decisions
- **Migration placement.** It is a separate helper called after the parse, not part of `parseLayout`, so that saving never re-joins walls on purpose left unlinked.
- **Boot status line.** The boot path was silent until now. It now shows this one line, once, as the brief asked.
- **Candidate ring size.** The hollow candidate ring scales by the same factor as the joint node, so it does not take over a short wall either.
- **Merged status line.** On Carica the migration text goes into the same `#status` line as the load message, so the load shows one line.

## Concerns
- **The migration runs again if the user unlinks everything.** It runs whenever a loaded layout has no joints at all. If the user unlinks every wall and later reloads, the touching corners of each stand are joined again and the status line says so. This follows the brief's "no j1/j2 on any wall" rule.
- **The minimum hit radius is small.** At very low zoom the 6 px minimum is a small touch target. Grabbing a corner on a phone may need zooming in, though a tap still selects a wall.
- **Screenshots not inspected.** The smoke screenshots from this run were not opened to check the visual marker size on the phone view. Only the sizes the smoke test computes were checked.

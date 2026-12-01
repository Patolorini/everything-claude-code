# Report: wall joints ("punti d'incontro") for Espocentro 3D, Padiglione A

Date: 2026-11-30. Branch `claude/pensive-wozniak-pgi5nh`. One commit, "feat: add wall joints (meeting points)". It was not pushed.

Request, translated from Italian: "make it so that I can connect with a meeting point the walls that touch each other."

## What changed

### Data model
- **New wall fields.** A wall can now carry `j1` / `j2`, optional non-empty strings that give the joint id of endpoint 1 / 2. Every endpoint that shares an id belongs to one joint. Those endpoints always coincide.
- **Format.** The layout stays `version: 1`, and old files load unchanged.
- **Initial layout** (`config.js`). The four corners of every stand are linked. Corner `n` of stand `sK` is `j-sK-n`: wall `k` gets `j1 = j-sK-k` and `j2 = j-sK-(k mod 4 + 1)`. That makes 36 joints with 2 members each.

### `state.js`
- **Saving.** `pickWall` copies `j1` / `j2` only when they are present, so no `j1: undefined` keys are created. `serialize`, `saveLocal` and autosave therefore keep the joints.
- **Rejected input.** `parseLayout` rejects a `j1` / `j2` that is present but not a non-empty string: `''`, numbers, `null`, booleans, objects and arrays. The whole document is rejected (`ok: false`, nothing applied), the same as any other invalid field. The check runs before any wall is dropped.
- **Normalisation.** This runs after clamping and after degenerate walls are dropped. A joint is dropped silently (its fields are removed, no error) when any of these is true:
  - it has only 1 endpoint (for example, its other wall was dropped);
  - it holds both ends of the same wall;
  - any two of its endpoints are more than 0.05 m apart.

  A joint that is kept is made exact: every member moves to the first member's point. If that move would make a member wall degenerate, the joint is dropped instead.

### `geometry.clearanceWarnings`
- Two walls that share a joint id (on any end) are skipped for `gap` warnings. Exit warnings are unchanged. `warnings.js` gets this behaviour automatically, because it passes whole wall objects.

### Pure core (`EC.editorCore`; non-mutating, `null` = rejected, the input is never touched)
- **`propagate(layout, moves, c)`** is the internal helper behind every edit. Each endpoint that an edit sets carries all endpoints of its joint to the same point. It then checks every changed wall (finite, not degenerate, inside the hall). If any check fails, the whole edit returns `null`.
- **`move`, `stretch`, `rotate`** keep their old maths and now go through `propagate`:
  - moving or rotating a wall drags the joints at both of its ends, and the linked walls stretch to follow;
  - stretching an endpoint moves its whole joint;
  - propagation is not transitive: in a chain A-B-C, moving A moves only B's shared end, never the B-C joint.
- **`remove`** deletes the wall and dissolves any of its joints that are left with one endpoint.
- **`link(layout, idA, endA, idB, endB, opts)`**:
  - The two endpoints must be at most `opts.tol` apart (default `LINK_TOL = 0.3` m).
  - The joint goes to endpoint A's position, snapped when snap is on and clamped to the hall.
  - Existing joints merge. The id kept is A's, else B's, else a new `j-<n>` that is unique against every id in the layout.
  - It returns `null` when an id is unknown, an end is bad, both endpoints are on the same wall, the endpoints are too far apart, they are already in the same joint, or a member wall would become degenerate.
- **`autoLink(layout, wallId, tol = 0.3, opts)`** returns `{layout, wallId, links}`.
  - For each end of the wall, it tries every other wall's endpoint within `tol`, nearest first.
  - `links` counts the `link()` calls that succeeded. Endpoints pulled in by a merge are not counted.
  - It returns `links: 0` with the layout as given when nothing is near, and `null` for an unknown wall.
- **`unlink(layout, wallId)`** removes both fields from the wall and dissolves joints left with one endpoint. Nothing moves. It returns `null` when the wall is unknown or not linked.
- **`jointMembers(layout, jointId)`** returns `[{wallId, end}]` in wall order.
- **Additions not in the brief:**
  - `joints(layout)` returns `[{id, x, z, members}]`;
  - `linkCandidates(layout, tol)` returns `[{x, z}]`, the deduplicated endpoints closer than `tol` to an unlinked endpoint of another wall;
  - `LINK_TOL`.

### Editor (`EC.editor`, `index.html`)
- **New API:**
  - `linkWalls(idA, endA, idB, endB)` returns a boolean;
  - `unlinkWall(id)` returns a boolean;
  - `autoLinkWall(id, tol = 0.3)` returns the number of links made (0 means nothing was committed);
  - `jointScreenPositions()` and `candidateScreenPositions()` return client pixel positions (`[]` while the tool is off or not in top view). The smoke test uses them, and so could later tools.
- **"Pareti" panel:**
  - new buttons "Collega" (`#link-wall`) and "Scollega" (`#unlink-wall`), disabled when no wall is selected;
  - a status line `#wall-status`, set with `textContent` only;
  - a longer hint explaining the drop-to-link gesture.
  - The status messages are:
    - "Collegati N punti", or "Collegato 1 punto";
    - "Nessun muro vicino da collegare";
    - "Parete scollegata", or "La parete non è collegata";
    - after a drop: "Collegato a s4-w1: punto d'incontro di 3 estremità".
  - Every commit clears the status line.
- **Markers.** A new scene group, `jointOverlay`, is visible only while the Pareti tool is on in top view, with or without a selection.
  - Joint node: a filled square (`0x2e2e2e`, which renders mid-to-dark grey) with a white border, about 22 px across against about 15 px for the endpoint handles (scale factors 13 and 9 on a 1.7-unit square).
  - Link candidate: a hollow dark (`0x262626`) square frame about 31 px across (scale factor 18). It is drawn under the joint nodes, so it shows as a ring even around a joint.
  - All colours are in `OVERLAY_COLORS` and are R = G = B.
  - The markers are recreated when `EC.state.layout` is replaced. That covers edits, load, reset and board edits.
  - The markers share one set of geometries and materials, so a refresh only drops meshes and no GPU memory grows. The smoke memory checks are unchanged.
- **Input:**
  - On a press, the handles of the selected wall win first, then a joint node (within 15 px), then the wall pick.
  - A joint drag is the endpoint drag of the joint's first member, so the whole joint follows. The selection is not changed.
  - **Drop-to-link.** This happens on `pointerup` after an endpoint or joint drag that actually moved; a body move never links.
    - The editor looks for the nearest endpoint of another wall that is within 0.3 m and not already in the same joint.
    - It links the two with the target as endpoint A and `snapOn: false`, so the dragged end lands exactly on the target and the target does not move.
    - If that link would be rejected, it tries the next candidate.
  - **Drag steps.** The old `sameWall` check for the dragged wall is now `sameWalls`, which compares the coordinates and joints of every wall. A step that changes nothing, including through propagation, never commits or rebuilds.
- **README (Italian).** A new section, "Punti d'incontro", covers:
  - the joint and hollow markers;
  - drop-to-link;
  - Collega and Scollega;
  - moving a corner or a whole wall, and rejection when a wall would become too short;
  - deleting a wall;
  - no "Passaggio" warning between linked walls;
  - save and autosave;
  - old saves, which load without joints.
- **Header comments.** Those in `config.js`, `state.js`, `geometry.js` and `editor.js` are updated.

## RED / GREEN evidence

### RED 1: unit tests written first (`tests/joints.test.js`), before any implementation
Command: `node --test espocentro-3d/tests/*.test.js`
```
# tests 217
# pass 186
# fail 31
not ok 103 - initialLayout links the four corners of every stand (ids j-<stand>-<n>)   error: 'both ends linked: s1-w1'
not ok 104 - jointMembers lists {wallId, end} in wall order; unknown ids give []         error: 'core.jointMembers is not a function'
not ok 105 - link joins two close endpoints at endpoint A (snapped) ...                  error: 'core.link is not a function'
not ok 112 - autoLink links each endpoint to every endpoint within tol ...               error: 'core.autoLink is not a function'
not ok 116 - unlink detaches both ends of a wall; ...                                    error: 'core.unlink is not a function'
not ok 117 - unlink of one member of a 3-way joint keeps the other two linked            error: 'joint j-s1-2 has a single endpoint'
not ok 119 - stretch of a joined endpoint moves every endpoint of the joint              error: linked wall follows (deepStrictEqual)
not ok 125 - move is rejected when propagation makes a linked wall degenerate            error: Expected values to be strictly equal (null)
not ok 126 - move is rejected when propagation would leave a linked wall outside the hall error: Expected values to be strictly equal (null)
not ok 133 - parseLayout rejects joint ids that are not non-empty strings (nothing half-applied)
not ok 134 - parseLayout drops a joint whose endpoints are more than 0.05 m apart (no error)   error: Expected values to be strictly equal
not ok 138 - clearanceWarnings skips the gap between two walls of different stands that share a joint   error: Expected values to be strictly deep-equal
... (31 failures in total)
```

### GREEN 1: the core, state, geometry and initial layout
```
# tests 217
# pass 217
# fail 0
```
All 181 existing tests passed without changes once propagation was in place.

### RED 2: marker data and colours
I added three tests for `core.joints`, `core.linkCandidates` and the new `OVERLAY_COLORS` entries.
```
not ok 139 - joints lists every joint with 2+ endpoints at its point
not ok 140 - linkCandidates: unlinked endpoints of different walls closer than 0.3 m, deduplicated
not ok 141 - joint and candidate marker colours are neutral grey and differ from the endpoint handle
# tests 220
# pass 217
# fail 3
```
After the implementation: `# tests 220 # pass 220 # fail 0`.

### RED 3: the smoke test
- **Run 1.** I ran the new `checkWallJoints` on the working tree, with the core done and no UI yet:
  - `SMOKE_OUT_DIR=<scratch>/red node espocentro-3d/tests/smoke.mjs` exited with 1:
    ```
    SMOKE FAIL: EC.editor joint API missing (linkWalls, unlinkWall, autoLinkWall, jointScreenPositions, candidateScreenPositions)
    ```
- **Run 2.** I ran it against the old code: a `git archive HEAD` copy with the new `smoke.mjs` and `joints.test.js`, using `NODE_PATH=/opt/node-tools/node_modules`.
  - The smoke test failed with the same message.
  - The unit run there gave `# tests 220 # pass 186 # fail 34`.
- **Run 3.** On the first run with the UI, one problem was in my own check. The API section counted hollow candidates through `candidateScreenPositions()`, which by design returns `[]` while the tool is off:
  ```
  SMOKE FAIL: hollow candidates before/after linking: 0 / 0
  ```
  I changed the check to use `EC.editorCore.linkCandidates`.

### GREEN (final)
Command: `node --test espocentro-3d/tests/*.test.js`
```
# tests 220
# pass 220
# fail 0
```
Command: `SMOKE_OUT_DIR=<scratchpad>/shots node espocentro-3d/tests/smoke.mjs` (exit 0)
```
joint drag: j-s4-2 {"x":30.099999999999998,"z":6.7} -> {"x":31.1,"z":5.9}, selection null
endpoint drop: s10-w1.e2 -> {"x":26.2,"z":6.7} joint j-s4-1 (3 members), status "Collegato a s4-w1: punto d'incontro di 3 estremità"
joints (top view, 36 joints, 1 hollow candidate(s)): .../shots/espocentro-joints-top.png
grayscale: 328 non-board objects, 5 canvas textures, 380928 pixels checked; ...
boards: 10 boards, memory {"g":98,"t":5} stable over 5 rebuilds
SMOKE OK
```

## Tests added
### `tests/joints.test.js` (new, 39 tests)
- **Initial layout:** 36 corner joints with 2 members each, and ids of the form `j-sK-n`.
- **`jointMembers`:** results in wall order; an unknown id gives `[]`.
- **`link`:**
  - snapped and unsnapped placement at endpoint A;
  - rejections: farther than 0.3 m, a bad end, an unknown id, the same endpoint, both ends of one wall, endpoints already joined (either order), and a wall that would become degenerate;
  - a third wall merged into a corner, giving a joint with 3 members;
  - two existing joints merged into one with 4 members;
  - new ids that never clash with existing ones.
- **`autoLink`:**
  - 3 links across 2 ends, with a too-far endpoint ignored;
  - nothing near returns 0 links and the same walls; an unknown wall returns `null`;
  - a wider `tol` is honoured, and a second run returns 0;
  - a link that would degenerate a wall is skipped while the rest are kept.
- **`unlink`:**
  - removes the fields;
  - dissolves 2-member joints and keeps the rest of a 3-member joint;
  - returns `null` for an unknown or unlinked wall.
- **`stretch`:**
  - moves the whole joint, including a 3-member joint;
  - is rejected when a linked wall would become degenerate;
  - in the chain A-B-C, only the A-B joint moves.
- **`move`:**
  - drags both joints and leaves the opposite wall untouched;
  - in the chain A-B-C, C is untouched;
  - is rejected when a linked wall would become degenerate;
  - is rejected when propagation would put a wall outside the hall (`move` and `stretch`).
- **`rotate`:** drags both joints, and is rejected when a linked wall would become degenerate.
- **`remove`:** dissolves a 2-member joint and keeps the rest of a 3-member joint.
- **State:**
  - the round trip adds no undefined keys;
  - old layouts without joints still load;
  - bad joint shapes are rejected with nothing applied;
  - a joint wider than 0.05 m is dropped, and one within 0.05 m is made exact;
  - joints with a single endpoint or with both ends of one wall are dropped;
  - a joint whose wall was dropped as degenerate is dropped;
  - `saveLocal` / `loadLocal` keep the joints.
- **Clearance:** shared joints are skipped; joints on different ends, and a third wall that is close but not in the joint, still warn.
- **Marker data and colours:** `joints`, `linkCandidates` (including 0.29 m against 0.31 m), and the new `OVERLAY_COLORS` entries.
- **Helper.** Every successful result goes through a `valid()` helper. It checks that every joint has 2 or more members that coincide exactly, that every wall is inside the hall and not degenerate, and that the walls deep-equal themselves after `serialize` and `parseLayout`.

### `tests/smoke.mjs`: new `checkWallJoints`
- **Before linking:** a touching wall of s2 against an s1 corner gives one "Passaggio" warning.
- **Linking:**
  - `autoLinkWall` returns 2, and a second call returns 0;
  - both ends join the corner joints;
  - the hollow candidates go from 2 to 0;
  - the gap warning disappears, which covers jointed walls of different stands.
- **Propagation:**
  - `stretchWall` of a joined end moves all 3 walls;
  - `moveWall` pulls the s1 and s2 corner walls;
  - a stretch that would collapse `s1-w2` returns `false` and leaves the layout as it was.
- **Delete and unlink:**
  - `deleteWall` turns a 3-member joint into a 2-member joint and dissolves the other corner;
  - `unlinkWall` returns `true` and then `false`;
  - `linkWalls` relinks.
- **Save and load:** Salva, then a change, then Carica(true) restores the same walls and joints, compared key by key. The stored JSON carries the joints.
- **Overlay:**
  - `jointOverlay` exists and is hidden while the tool is off;
  - with the tool on and no selection it is visible, with 36 joint markers and at least 2 candidate markers;
  - none of them is counted as a wall.
- **Buttons:**
  - disabled without a selection;
  - "Collega" shows "Collegati 2 punti", then "Nessun muro vicino da collegare";
  - "Scollega" unlinks and says so.
- **Real mouse drag of joint node `j-s4-2`:**
  - both walls move to the drop point (within 0.15 m), and their far ends stay;
  - a synthetic joint drag rebuilds 0 times on steps that change nothing.
- **Real drag of a free wall's endpoint handle to 0.16 m from s4 corner 1:** the endpoint snaps exactly onto (26.2, 6.7), joins `j-s4-1` (3 members), and the status says "Collegato ...".
- **Screenshot:** `espocentro-joints-top.png`.

## Screenshots
They were saved in `/tmp/claude-0/-home-user-everything-claude-code/c39c0118-6b23-5704-a7e5-cb40a6cfc6e1/scratchpad/shots/` and are not committed.
- **`espocentro-joints-top.png`** (top view, Pareti tool on, no selection, zoomed on s1/s2). The scene is the initial layout plus wall `s2-w9`, which bridges the aisle from the s1 corner (9.7, 6.7) to the s2 corner (12.6, 6.7). Only its s1 end is linked.
  - Every stand corner shows a filled mid-grey square with a white border. These are clearly bigger than lanterns and read as filled, not hollow.
  - The s1 corner where three walls meet looks the same.
  - At the s2 corner, a thin dark hollow square frame surrounds the joint node. This is the unlinked touching end of `s2-w9`: the candidate.
  - The aisle rods are thin dark lines.
  - The Pareti panel shows "Collega" and "Scollega" (disabled, since nothing is selected) and the new hint.
  - The warnings panel reads "Avvisi (0)".
- **`espocentro-smoke-edit.png`** (the existing editor screenshot after the real body drag of `s5-w2`).
  - The dragged wall carries the dark selection band.
  - Its small white endpoint handles sit on top of the bigger joint nodes.
  - The two linked walls of s5 stretched to follow, so the stand is now wider.
  - The opposite wall did not move.
- **`espocentro-grey-top.png`** and **`espocentro-smoke-boards.png`** (top views with the Quadretti tool active). I opened both. No joint or candidate markers appear: the corners show only the white panels and lanterns. This confirms the overlay is visible only in the Pareti tool.
- The other smoke screenshots (walk view, WC door, final views) are in the same folder. I did not inspect them for this change; the smoke checks on them passed.

## Files changed
- `espocentro-3d/js/config.js` (corner joints in `initialLayout`, Wall doc)
- `espocentro-3d/js/state.js`
- `espocentro-3d/js/geometry.js`
- `espocentro-3d/js/editor.js`
- `espocentro-3d/index.html` ("Collega", "Scollega", `#wall-status`, hint)
- `espocentro-3d/README.md`
- `espocentro-3d/tests/joints.test.js` (new)
- `espocentro-3d/tests/smoke.mjs`
- `docs/superpowers/reports/2026-11-30-wall-joints-report.md` (this file)

## Decisions and deviations from the brief
- **Extra arguments.**
  - `link` takes an optional 6th argument, `opts` (`snapOn`, `step`, `hall`, `tol`).
  - `autoLink` takes an optional 4th argument, `opts`.
  - The brief's positional signatures are otherwise kept.
- **Drop-to-link does not snap.** It calls `link` with the target as endpoint A and `snapOn: false`, so the dragged end lands exactly on the target ("snaps to it") and an off-grid target is never nudged. `Collega` and `linkWalls` use the Snap checkbox, as the brief says.
- **Already joined returns `null`.** `link` returns `null` (rejected) for two endpoints already in the same joint, so `linkWalls` returns `false`.
- **What `autoLink` counts.** It counts successful `link` calls. Endpoints that join only through a merge are not counted.
- **Hall check.** The "propagation would exit the hall" rule is kept as a final check on every changed wall, but it is defensive. With consistent joints, every member is sent to a point the edit has already clamped, so a normal layout cannot reach it. The unit test uses an `opts.hall` (10 x 10 m) smaller than the layout.
- **Exact joints on load.** Joints that are kept on load are made exact by moving members to the first member's point. The brief only said to drop joints that do not coincide; making the kept ones exact lets the core rely on exact coincidence.
- **Extra API.** `joints`, `linkCandidates`, `LINK_TOL`, `jointScreenPositions`, `candidateScreenPositions` and `#wall-status` are additions. The status lives in the Pareti panel, because `#status` is cleared on every commit by `EC.onLayoutChanged`.
- **Selection during a joint drag.** A joint-node drag does not change the selection. The handles of the selected wall keep priority over joint nodes, so grabbing a selected wall's corner handle behaves as before, now moving the whole joint.
- **Hollow candidate size.** The candidate marker is larger than a joint node, so that it stays visible around a joint. Otherwise it would be hidden by the joint node at the same point.
- **Existing tests.** No existing test needed changes.

## Concerns
- **Old autosaves have no joints.** A browser that already has an autosave restores it at boot, and that layout has no joints. The corner joints appear only after "Ripristina pianta" or "Collega" on each wall. The README says so. In that state, every stand corner shows a hollow candidate marker, which at least makes this visible.
- **Propagation is one level deep, by design.** Moving one wall of a stand stretches its two neighbours but leaves the opposite wall where it is. Rotating a stand wall therefore skews the stand rather than turning it.
- **The joint node covers the end of a wall.** Pressing within 15 px of a corner of an unselected wall grabs the joint instead of the wall body. To move the whole wall, grab it away from its ends. The existing body-drag smoke check grabs the middle of the wall and still passes.
- **Distinguishing markers relies on the dark/white border.** All markers are grey. Joint nodes (filled) and candidates (hollow ring) differ by fill and size.

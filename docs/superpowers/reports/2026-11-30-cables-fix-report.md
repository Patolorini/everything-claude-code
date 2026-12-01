# Cables fix report (review findings, power network) - 2026-11-30

Branch `claude/pensive-wozniak-pgi5nh`, on top of c7dba45 (joints fix).
Roles: tdd-guide (RED, then GREEN, for each behaviour change) and e2e-runner (Playwright smoke at a 390x800 touch phone view).

## Scope

Fixed: IMPORTANT 1 (touch use of the Cavi tool), IMPORTANT 2 (phone panel layout), and minors 1 to 8 plus 10.
Not touched, as agreed: shared UI-helper deduplication, splitting power.js, colours.

## RED

### Unit: new file `espocentro-3d/tests/cables-fix.test.js`

Command: `node --test espocentro-3d/tests/cables-fix.test.js`, run before any code change.

```
not ok 1 - a stand board with id 'toString' is not powered and is reported unpowered
not ok 2 - a cable with id 'toString' survives sanitizeCables
not ok 3 - a main board with id '__proto__' gets a feeder entry and feeds its cables
ok 4 - a stand board with id 'constructor' fed by a cable is powered
not ok 5 - a cable is live only when its target exists and is not a main board
ok 6 - a cable into a board that is already fed (second path) is still live
not ok 7 - CABLE_Y is exported once by power.js and stands.js does not define its own
not ok 8 - power.js header documents the feeder rule (fewest hops, then layout order of the mains)
not ok 9 - boards.js has no second copy of the cable cleanup (removeBoardCables only)
not ok 10 - power.js lists use the shared powerText helper (no duplicated strings)
not ok 11 - every lookup keyed by id uses a prototype-free map or hasOwnProperty
# pass 2
# fail 9
```

Tests 4 and 6 are guard tests that already passed. They pin behaviour that the fix must keep.

### Smoke: new `checkPhoneCables(browser)` in `espocentro-3d/tests/smoke.mjs`

The check runs in a 390x800 context with `hasTouch: true`. It uses real `page.touchscreen.tap` calls, synthetic `PointerEvent`s with `pointerType: 'touch'` for the jittery tap and for a drag (page.touchscreen has no move), and mouse clicks.

To get a short loop, I ran it alone from a temporary copy of the smoke file whose `main()` called only this check. That copy has since been deleted. Output against the old code:

```
SMOKE FAIL: phone: the "Cavi" button is not fully on screen: {"left":372.23,"top":62,"right":431.39,...}
SMOKE FAIL: phone: no visible Cavi instruction in the status line after activation: {"status":"","statusShown":false,...}
SMOKE FAIL: phone: a tap on main-2 did not arm it: ...
SMOKE FAIL: phone: Esc did not disarm the source: ...
SMOKE FAIL: phone: tap-tap main-2 -> A did not create the cable: {"cables":[]}
SMOKE FAIL: phone: a jittery tap (5 px) on A did not arm it: ...
SMOKE FAIL: phone: tap A then a tap 10 px off B did not create A -> B: ...
SMOKE FAIL: phone: a second tap on the armed board did not disarm it: ...
SMOKE FAIL: phone: a tap on empty floor did not disarm: ...
SMOKE FAIL: phone: a drag back onto its own board is silent: ...
SMOKE FAIL: phone: reset did not disarm the armed source: ...
SMOKE FAIL: phone: the Cavi panel covers the side panel (warnings): {"panel":{"top":104,"bottom":606,...},"side":{"top":468,"bottom":788,...}}
SMOKE FAIL: phone: with long lists the Cavi panel covers the plan (main-1 at {"x":31.6,"y":449.8,"onCanvas":false})
```

What the RED phone screenshot showed: the Cavi panel ran from y=104 to y=606. It covered the whole floor plan (the plan sits at about y=349..451) and the top of the warnings panel. The "Cavi" toolbar button was cut off at the right edge, so only about 18 px of it was on screen.

## GREEN

```
$ node --test espocentro-3d/tests/*.test.js
# tests 275
# pass 275
# fail 0

$ SMOKE_OUT_DIR=<scratch>/green node espocentro-3d/tests/smoke.mjs
...
phone joints: 5.27 px/m, 3.9 m wall = 20.6 px, joint hit 6 px; ...
phone cables: 5.27 px/m; panel {"left":12,"top":104,"right":378,"bottom":337.39,"width":366,"height":233.39}, side {"left":12,"top":468,"right":312,"bottom":788,"width":300,"height":320}; screenshot .../espocentro-cables-phone.png
SMOKE OK
```

That is 264 unit tests before this fix plus 11 new ones. Every existing smoke check still passes, including the desktop mouse drags, "drop on empty floor" and the leak check.

## What changed

### IMPORTANT 1: Cavi tool on touch (`js/power.js`)

- **Tap-to-connect.**
  - A press on a board that ends without crossing the drag threshold is a tap.
  - With no source armed, the tap arms that board. The status line shows "Tocca il quadretto da alimentare" in neutral white, and the overlay group `cableOverlay` draws a grey square `cableSource` under the board, grown by 8 px on each side.
  - A tap on another board calls `editor.addCable(armed, target)` and disarms. On success the status is cleared; an error ("Quadro già alimentato da un altro cavo", ...) stays in it.
  - A tap on the armed board again disarms it.
  - So do a press on anything that is not a board (empty floor or a cable), Esc, a drag, turning the tool off, a mode change, and load or reset.
  - The same path serves mouse clicks.
- **Drag feedback.**
  - A drop on nothing still says "Rilascia il cavo su un quadretto".
  - A drop back on the source board now says "Rilascia il cavo su un altro quadretto (o tocca un quadro e poi l'altro)" instead of nothing.
- **Touch tolerances.**
  - The drag stores the `pointerType` it started with. For `touch`, the press pick and the drop pick both use 18 px (mouse and pen keep 6 px), and the drag threshold is 8 px (mouse keeps 3 px).
  - The pick is still the nearest board centre among the footprints grown by the tolerance.
- **Instruction.**
  - Turning the tool on writes the instruction to `#cable-status` with class `info`, styled neutral in index.html. Errors keep the pink error colour.
  - The panel's `.hint` stays, with the tap-tap wording added. It is still hidden on phones, which rely on the status line. On desktop the hint and the status line say the same thing until the first action clears the status; after that the hint keeps the instruction visible.
- **API additions.**
  - `EC.editor.armedCableSource()` returns the armed board id or null.
  - `EC.editor.cancelCable()` cancels a drag in progress and clears the armed source.

### IMPORTANT 2: phone panel layout (`index.html`, inside `@media (max-width:560px)`)

- `#cables-panel`:
  - `box-sizing: border-box`
  - `max-width: calc(100vw - 24px)`
  - `max-height: max(96px, calc(50vh - 14vw - 112px))`, followed by the same rule with `dvh`
  - The panel already had `overflow: auto`.
- `#cable-list` and `#power-list`: `max-height: 10vh`, then `10dvh`, with `overflow: auto`.
- `#toolbar button`: `padding: 7px 8px; font-size: 13px`, so all five buttons fit on a 360 to 390 px screen. A probe at 360x800 put the "Cavi" button's right edge at x=355; the smoke check covers 390 px only.

### Minors

1. **Id-keyed lookups.**
   - power.js now builds `byId`, `out`, `usedPorts`, `newCableId` and the `sanitizeCables` maps with `Object.create(null)`.
   - The `feeder` returned by `computePower` stays a plain object, because existing tests compare it with `deepStrictEqual`. Its entries are written with `Object.defineProperty`, so a main board with id `__proto__` gets a real own entry.
   - warnings.js `powerWarnings` (`on`) and the `displayWarnings` groups use null-prototype maps. So do stands.js `on`, `live` and `pos`.
2. **Live cables.** A cable counts as live only when its source is powered and its target exists and is not a main board.
3. **Header.** The power.js header now states the real feeder rule: a single breadth-first search from all main boards, queued in layout order, so the fewest hops win and ties go to layout order. The header also documents the touch use, the hook and the new API.
4. **Shared text.** `fillLists` writes each line with `powerText(layout, id)`. The class (`on` / `off`) comes from the feeder map, since main boards feed themselves.
5. **README (with 10).** It now covers Backspace deleting a cable, Esc cancelling a drag or disarming, load and reset disarming, main boards shown as "Fonte (quadro principale)", the tap-tap use on touch and with the mouse, and the instruction in the status line.
6. **List refresh.**
   - The lists are no longer refilled inside `scene.onBeforeRender`.
   - `EC.refreshWarnings()` (warnings.js) now calls `EC.refreshCables()`, which power.js defines. It runs after every edit, load and reset, refills the lists when the panel is shown, updates "Elimina cavo", and disarms when the armed board no longer exists.
   - files.js `clearSelection` (the load and reset path) calls `EC.editor.cancelCable()`.
   - I did not use `EC.onLayoutChanged` as the hook, because files.js assigns it after `initCables` and would overwrite anything power.js put there.
7. **One `CABLE_Y`.** power.js defines it once and exports it as `CABLE_Y` (Node) and `EC.CABLE_Y` (browser). stands.js reads `EC.CABLE_Y`, and the cable picking in power.js uses the same value.
8. **boards.js.** `remove()` now always calls `c.d.power.removeBoardCables`. The inline copy is gone; power.js is always present, through `require` in Node and through `EC.powerCore`, which is loaded first, in the browser.

## Decisions

- **Panel height: I did not use the suggested value.** The review suggested `calc(100dvh - 116px)` or `bottom: 12px` with lists capped at 30dvh. On a 390x800 screen that still lets the panel reach y≈684 to 788. Two things rule that out:
  - Both panels sit at `left: 12px`, so they always overlap horizontally, and only vertical room keeps them apart. `#side-panel` can grow to 40vh (its top at y=480).
  - The floor plan is centred in the view at about y=349..451. A panel over the plan swallows the taps the tool needs.

  I capped the panel at 50vh minus about half the plan's height (14vw) minus its 104 px top, never below 96 px. Its bottom then ends above the plan, and the plan ends above the side panel. The smoke check loads the worst case: 18 extra boards, long lists, and a side panel at its 40vh cap. It asserts that both boxes are on screen, that they do not intersect, and that a board at the plan's edge is still on the canvas (`elementFromPoint`).
- **Toolbar on phones.** "Cavi" was clipped (right edge at x=431 on a 390 px screen), so tapping the tool button was unreliable. The smaller padding and font in the media query is the smallest fix I found.
- **Disarm after a failed second tap.** After a second tap the source is always disarmed, whether or not the cable was created. The error stays in the status line, and a new attempt starts from a clean state.
- **`standBoxes` in boards.js left as `{}`.** Its result is a public map, and tests compare it as a plain object. Changing it is outside the listed lines, so I left it.

## Screenshots (looked at)

All of these were saved to the scratch dir by the GREEN smoke run.

- `espocentro-cables-phone-armed.png` (390x800, main-2 armed):
  - The whole toolbar fits, and "Cavi" is highlighted.
  - The Cavi panel shows "Elimina cavo", then "Tocca il quadretto da alimentare" in white, then the Quadri list. It ends at y≈230, well above the plan.
  - A grey square marks main-2 at the bottom right of the plan.
  - The warnings sit at the bottom, uncovered.
- `espocentro-cables-phone.png` (390x800, 20 boards, 4 cables):
  - The panel ends at y=337, just above the plan. Inside it, the Cavi and Quadri lists are each capped and scroll; the 4th cable line is cut at the edge of its scroll box.
  - The plan, with its yellow cables, is fully visible.
  - The side panel (Salva/Carica plus a long list of "Quadretto non alimentato" lines) starts at y=468 with a clear gap.
- `espocentro-cables-top.png` (desktop):
  - The instruction shows in white in the status line, and the grey hint under it says the same thing until the first action.
  - The lists and cables look as before.

## Files

- `espocentro-3d/js/power.js`, `js/warnings.js`, `js/stands.js`, `js/boards.js`, `js/files.js`
- `espocentro-3d/index.html`, `espocentro-3d/README.md`
- `espocentro-3d/tests/cables-fix.test.js` (new), `espocentro-3d/tests/smoke.mjs` (`checkPhoneCables` and two phone screenshots)
- this report

## Concerns

- **Panel height is a heuristic.** The cap assumes the fit view centres the plan vertically and that the plan is about 28% of the screen width tall. On a very short phone in portrait the floor stays at 96 px, and the lists scroll inside a small box. Landscape phones wider than 560 px use the desktop layout, and there the panel at the top right can still cover part of the plan, as it did before this fix.
- **Desktop overlap is unchanged.** On desktop the Cavi panel still covers the top-right corner of the plan (seen in `espocentro-cables-top.png`). That was already the case and is out of scope.
- **18 px touch tolerance.** At fit zoom two boards in the same stand closer than about 7 m apart (36 px) can both fall inside the tolerance. The nearest centre wins, so a tap between them may pick the one the user did not mean. Zooming in resolves it.
- **Synthetic touch only.** The smoke check uses Chromium's emulated touch (`page.touchscreen`) and synthetic `PointerEvent`s. No real device was tested.
- **One intermittent smoke failure, outside the cables code.** One full run after the final change failed with `second boot of the migrated autosave: status "Angoli degli stand ricollegati (36 punti d'incontro)", 36 joints`. That line is in `checkLegacyJoints` from c7dba45, and the two reruns right after it passed (SMOKE OK). It looks like a race between the 500 ms debounced autosave and `page.reload()`: the first boot's migrated autosave was apparently not yet stored, so the second boot migrated again. This fix does not touch that path. The reviewer of c7dba45 may want to look at it.

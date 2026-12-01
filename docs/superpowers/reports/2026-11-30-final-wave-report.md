# Final wave: handle sizing on phones, README joints wording, autosave flake, cable arming

Date: 2026-11-30. Branch `claude/pensive-wozniak-pgi5nh`, on top of a90196d. One commit, "fix: handle sizing on phones, README joints wording, autosave flush". It was not pushed.

I worked test-first, RED then GREEN, following the tdd-guide role, and wrote the browser checks following the e2e-runner role. I did not dispatch any subagents. The coordinator added item 4 (cable arming) mid-task, and it is in the same commit.

## 1. Selection handles on phones (editor.js)

**Cause.** `HANDLE_HIT_PX = 14` was fixed, and `handleAt` runs before `jointAt`. At phone fit zoom (5.27 px/m), a selected 3.9 m wall is 20.6 px long, so its two 14 px end handles covered the whole wall. A drag from the middle of the wall therefore stretched it instead of moving it. A tap on the wall's own corner took the handle path, where `d.joint` is null, so the tap fallback never ran.

**Fix.**
- **New helper `core.handleSizePx(wallPx) -> {hit, r}`.** `hit = min(14, jointSizePx(wallPx).hit)`, and `r = 9 * hit / 14`. On long walls this gives 14 / 9, so the desktop is unchanged. On a phone it gives 6 px, the same 6 px floor as the joint nodes. `HANDLE_R_PX` and `HANDLE_HIT_PX` moved into the core so that Node can test the helper.
- **Where it applies.** The hit test in `handleAt` and the drawn size in `onBeforeRender` both size each end handle by `shortestWallAt` at that endpoint, exactly like the joint marker there. So a handle is never bigger than the joint node under it. The rotate handle sits 34 px off the wall and keeps 14 / 9.
- **Tap fallback.** A tap that does not move now runs on an end handle as well as on a joint (`d.joint || d.kind === 'e1' || d.kind === 'e2'`). It selects the wall under the pointer (`pickAt`), or else keeps the dragged wall.
- **Rotate handle excluded.** It sits 34 px off the wall centre; on a phone that is about 6.5 m into the stand, near the far wall. A tap there must not jump the selection to another wall. A smoke assertion covers this. The assertion also passed with the broader first version, `d.kind !== 'move'`, but I narrowed the condition anyway, because the result depends on the geometry.

## 2. README wording (joints migration)

The old sentence said legacy layouts are re-linked "una sola volta". That is wrong. `migrateLegacyJoints` runs on every load (boot autosave, Carica, Carica da file) whenever the layout has no joint at all.

The README now says that a pianta with no punti d'incontro is re-linked on every load, and that this includes a pianta where every link was removed with "Scollega". It also says that a single remaining joint prevents any re-linking.

I made the same correction to the `migrateLegacyJoints` doc comment in state.js, which also said "one-time".

## 3. Flaky smoke check `checkLegacyJoints`: the cause was the test, not the product

**Investigation.** I wrote an instrumented copy of the check in the scratchpad (`legacy-loop.mjs`). It uses the same init-script seed and logs, at the reloaded document's start, the sessionStorage guard, the localStorage keys and a marker written on `pagehide`.

**Result: 13 of 30 runs were BAD with the original seeding.**
```
BAD 3  ... "init2":{"seededBefore":null,"keys":["mark","ph","seedcount",...autosave]}, "ph":"6.2", "seedcount":"2", status "Angoli degli stand ricollegati (36 ...)", s1w1z2 6.7
BAD 8  ... "init2":{"seededBefore":null,"keys":[]}, "mark":null, "ph":null, "seedcount":"1", status "Angoli degli stand ricollegati (36 ...)"
bad 13/30
```

**What the runs show.**
- In every BAD run, the `sessionStorage` "seeded" guard read `null` at the start of the reloaded document. So the init script wrote the legacy layout into the autosave slot again, the second boot migrated it again, and the status line showed the migration message. That is exactly the failure seen once in the cables-fix run.
- In most BAD runs, the `pagehide` marker (`ph: "6.2"`) shows that the app's existing `pagehide` flush did store the stretch made less than 500 ms before the reload. The re-seed then overwrote it.
- A separate probe (`reload-probe.mjs`) isolates the cause:
  - reload with no init script: 25 of 25 runs kept both storages;
  - reload with an init script that only reads storage at document start: 2 of 25 runs lost localStorage in the reloaded document.

  Web Storage touched from a Playwright init script at document start sometimes sees a stale or empty storage after a reload in Chromium over `file://`. The app reads storage only when its scripts run, never at document start.

**Conclusion.** This is a test-harness race, not lost user data. The 500 ms debounce is already flushed synchronously on `pagehide` into the same autosave slot (`autosave.flush()` → `EC.saveLocal(..., keyedStorage(st, AUTOSAVE_KEY))`). The check now proves this. I did not add a `visibilitychange` flush, because it is not the cause; it remains possible hardening for mobile tabs that are killed in the background.

**Test fix (smoke.mjs `checkLegacyJoints`).**
- **No init script.** The legacy autosave is seeded from another `file://` page of the same origin (`js/config.js`, where no app runs), and then `index.html` is opened. A probe of this seeding passed 20 of 20 runs.
- **No fixed wait.** `waitForTimeout(800)` is replaced by `waitForFunction` on the stored autosave having 36 linked walls.
- **New assertion.** After the reload, the check asserts that `s1-w1.z2 === 6.2`. This proves that an edit made less than 500 ms before a reload survives through the `pagehide` flush.

**Proof.**
- The scratch loop with the new seeding (`legacy-loop-fixed.mjs`, 30 runs, each checking status '', 36 joints and the kept stretch): `bad 0/30`.
- 5 full smoke runs in a row after all changes, including the final narrowing of the tap fallback to end handles:
```
run 1 exit=0 0 fails, SMOKE OK
run 2 exit=0 0 fails, SMOKE OK
run 3 exit=0 0 fails, SMOKE OK
run 4 exit=0 0 fails, SMOKE OK
run 5 exit=0 0 fails, SMOKE OK
```

## 4. Cable source stayed armed only until any press (power.js, added by the coordinator)

**Cause.** The armed source was disarmed on `pointerdown` anywhere off a board. Starting a pan or a pinch therefore disarmed it.

**Fix.**
- **When it disarms.** A press off the boards (floor or cable) is now tracked as `press`. Only an unmoved, single-finger release disarms the source; `pressEnd` handles this. A tap must also not land over a board (the 18 px touch / 6 px mouse tolerance) for its release to disarm.
- **Pan and pinch.** Moving past 8 px (touch) or 3 px (mouse) marks the press as moved. A second pointer marks it as multi.
- **Second finger.** While a press is down, a second finger is left to walk.js for the pinch. It starts no board drag and does not disarm, even when it lands on a board.
- **Stale press.** A new primary pointer, or the same pointer id, drops a stale press, so a lost release can never block input.
- **Still disarming.** Esc, a tool switch, a mode change, Carica and Ripristina still disarm. A mode change also drops the press.
- **Decision: tap on a cable while armed.** It still selects the cable. It now disarms only on an unmoved release, not on the press. The README says this ("toccare il pavimento vuoto (o un cavo) senza trascinare").
- **Tap-to-connect branch.** It now calls `arm(null)` instead of `armed = null`, so the source highlight is dropped through the normal path. The `addCable` error is written after that call, so it stays visible.

## RED evidence

Command: `node --test espocentro-3d/tests/*.test.js` with the new `tests/final-wave.test.js`, before any code change:
```
not ok 83 - handleSizePx: 14 px hit and 9 px drawn on long walls (desktop unchanged)
not ok 84 - handleSizePx: capped like the joint nodes on short walls, never under 6 px
not ok 85 - handleSizePx: never bigger than the joint node at the same wall length
# pass 275
# fail 3
```

Command: `SMOKE_OUT_DIR=<scratch>/red node espocentro-3d/tests/smoke.mjs` with the new checks, before any code change:
```
SMOKE FAIL: phone handles: a drag from the middle of the selected s5-w1 did not move it (stretched?): {"w0":{... "x1":33,"z1":6.7,"x2":36.9,"z2":6.7 ...},"w1":{... "x1":33,"z1":4.4,"x2":36.9,"z2":6.7 ...}}
SMOKE FAIL: phone handles: end handle hit radius null px is not capped
SMOKE FAIL: desktop handles: end handle hit radius null px, expected 14
SMOKE FAIL: phone: a pan on the floor disarmed the source: {"status":"","armed":null,...}
SMOKE FAIL: phone: a pinch (second finger on a board) disarmed the source or made a cable: {"status":"Rilascia il cavo su un quadretto","armed":null,...}
SMOKE FAIL: phone: after pan and pinch a tap on B did not connect A -> B: {... "armed":"s8-b1" ...}
(+ three follow-on failures in the later phone cable lines, caused by the missing cable)
```

For item 3, the RED evidence is the 13/30 instrumented loop above. A single full run passed the legacy check by chance.

## GREEN evidence

The unit tests pass, `# tests 278 / # pass 278 / # fail 0` (275 before, plus 3 new).

The smoke run printed SMOKE OK, with these lines:
```
phone handles: 5.27 px/m, end handle hit 6 px; body drag moved s5-w1 by {"x":0,"z":-2.3}, corner tap -> {"type":"wall","id":"s5-w4"}
desktop handles: 17.30 px/m, end handle hit 14 px; e2 drag z2 12.8 -> 15.1
legacy joints: boot "Angoli degli stand ricollegati (36 punti d'incontro)", autosave 36 linked walls; ...
phone cables: armed through pan + pinch, then tap -> ["main-2>s9-b1","s9-b1>s8-b1"]
SMOKE OK
```

## New and changed checks

- **`checkPhoneHandles`, phone (390x800).** It does not clear the selection first.
  - It selects s5-w1 by clicking its middle, then drags the middle 12 px up. Both endpoints must move by the same delta with the same length (a move, not a stretch), and the wall must stay selected.
  - It then taps the corner: the layout must be unchanged, and the selection must be a wall with an endpoint at that corner. A tap on the rotate handle must keep s5-w1 selected and leave the layout unchanged.
  - The end-handle hit must be between 6 and 14 px.
- **`checkPhoneHandles`, desktop (1280x720).** The end-handle hit must be 14. A drag that starts 12 px off the e2 handle's centre must still stretch s5-w2.
- **`checkPhoneCables`, armed through pan and pinch.** The check arms A, pans on the floor, and pinches with two pointers (the second lands on B). The source must still be armed with its status text. Then a tap on B (position recomputed) must create A→B. After a second "Dall'alto", a plain tap on the floor must still disarm.
- **Robustness edit.** One later `removeCable` lookup in `checkPhoneCables` is now null-safe, so a failure is reported instead of throwing.

## Files

- `espocentro-3d/js/editor.js`: `handleSizePx`, capped end handles (hit test and drawing), tap fallback on end handles, doc comment.
- `espocentro-3d/js/power.js`: press-based disarm, pinch guard, `arm(null)` in tap-connect, doc comment.
- `espocentro-3d/js/state.js`: doc comment only (no longer "one-time").
- `espocentro-3d/README.md`: migration wording, handles on small screens, cable arming through pan and zoom.
- `espocentro-3d/tests/final-wave.test.js`: new, with 3 unit tests.
- `espocentro-3d/tests/smoke.mjs`: `checkPhoneHandles`, the pan/pinch arming check, and `checkLegacyJoints` made deterministic.
- `docs/superpowers/reports/2026-11-30-final-wave-report.md`: this report.

The scratch probes are not committed. They are `legacy-loop.mjs`, `legacy-loop-fixed.mjs`, `reload-probe.mjs` and `seed-probe.mjs`, all in `/tmp/claude-0/-home-user-everything-claude-code/c39c0118-6b23-5704-a7e5-cb40a6cfc6e1/scratchpad/`.

## Concerns

- **A tap on the selected wall's own corner can change which wall is selected.** It now selects the wall under the pointer, which was s5-w4 (the neighbour sharing the corner) in the smoke run. This follows the requested "select the picked wall" fallback, and the selection stays valid. A user may still expect the selection to stay on the same wall; keeping it would be a one-line change: prefer `d.id` when `pickAt` returns a wall that shares that corner.
- **Phone handles are small.** At 6 px hit with r ≈ 3.9 px, end handles on a phone at fit zoom are small targets. Zooming in restores them to the full 14 / 9 px.
- **No `visibilitychange` flush added.** It is not needed for the reload path. A mobile tab killed in the background without `pagehide` could still lose an edit made in the last 500 ms.
- **Init-script storage in `checkStorageContexts`.** Its "corrupt autosave" case still seeds storage through an init script. It does not reload, so it is not exposed to the same race, but it shares the same pattern.

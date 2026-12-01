// Browser smoke test for the Padiglione A scene.
//
// Opens index.html over file://, waits for window.EC.ready === true, fails on
// any console error or page error, checks the scene contract (EC.api, exit
// openings of exit.width in the walls, closed WC doors in a solid wall, the
// bar block), the stand contract
// (EC.state, 36 stand wall panels, 8 rods, lanterns per stand, leak-free
// EC.rebuild()), the navigation contract (EC.setMode walk/top, toolbar state,
// ceiling hidden from above, drag pan, wheel and touch-pinch zoom, no leaked
// requestAnimationFrame loops), the wall editor (EC.editor API, "Pareti"
// tool, real mouse drags of a wall body / endpoint / rotate handle that must
// not pan the view, R, Canc, "Aggiungi parete", Snap; no rebuild while a drag
// changes nothing, R/Canc ignored mid-drag), wall joints (autoLink / link /
// unlink, propagation of stretch / move, delete, save/load, no gap warning
// between jointed walls, joint and hollow candidate markers, Collega /
// Scollega, real drags of a joint node and of an endpoint dropped onto
// another wall's endpoint; on a 390x800 phone view a click on the middle of a
// wall or on a joint selects a wall and a joint drag still works; with a wall
// selected its capped end handles leave the middle free to move it, a tap on
// its corner keeps a wall selected, and at 1280x720 an endpoint drag still
// stretches; a legacy
// autosave / file without joints gets its stand corners joined again with a
// status line), the electrical boards ("Quadretti"
// tool, board API, main-board lock, size panel, per-stand list, distance label,
// real board drags, leak-free rebuild with boards), warnings (blocked exit,
// narrow passage deduped per stand pair, leak-free markers), save/load (failed
// loads never half-apply, errors as plain text, Salva/Carica/Scarica/Ripristina,
// silent autosave and boot restore, throwing localStorage -> download), the
// power network ("Cavi" tool: real mouse drags create cables, LEDs light up
// along a chain, click + Canc / "Elimina cavo" remove a cable, unpowered
// boards listed as informational warnings, leak-free rebuild with cables; on a
// 390x800 touch phone tap-tap creates a cable, Esc / floor tap disarm, a
// jittery tap still counts, an armed source survives a pan and a pinch, the
// Cavi panel stays on screen off the side panel),
// the grayscale structure (every material and canvas texture except boards,
// board LEDs, cables and warnings is neutral grey; main boards blue, stand
// boards orange) and
// saves screenshots to SMOKE_OUT_DIR
// (default: os.tmpdir()).
//
// Run: node espocentro-3d/tests/smoke.mjs
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const here = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(here, '..', 'index.html');
const outDir = process.env.SMOKE_OUT_DIR || os.tmpdir();
const shotPath = path.join(outDir, 'espocentro-smoke.png');
const overviewPath = path.join(outDir, 'espocentro-smoke-overview.png');
const standsPath = path.join(outDir, 'espocentro-smoke-stands.png');
const topPath = path.join(outDir, 'espocentro-smoke-top.png');
const walkPath = path.join(outDir, 'espocentro-smoke-walk.png');
const editPath = path.join(outDir, 'espocentro-smoke-edit.png');
const editAfterPath = path.join(outDir, 'espocentro-smoke-edit-after.png');
const boardsPath = path.join(outDir, 'espocentro-smoke-boards.png');
const finalTopPath = path.join(outDir, 'espocentro-final-top.png');
const finalWalkPath = path.join(outDir, 'espocentro-final-walk.png');
const greyTopPath = path.join(outDir, 'espocentro-grey-top.png');
const greyWalkPath = path.join(outDir, 'espocentro-grey-walk.png');
const wcDoorPath = path.join(outDir, 'espocentro-wc-door.png');
const jointsPath = path.join(outDir, 'espocentro-joints-top.png');
const cablesTopPath = path.join(outDir, 'espocentro-cables-top.png');
const cablesWalkPath = path.join(outDir, 'espocentro-cables-walk.png');
const phoneCablesPath = path.join(outDir, 'espocentro-cables-phone.png');
const phoneArmedPath = path.join(outDir, 'espocentro-cables-phone-armed.png');

function fail(msg) {
  console.error('SMOKE FAIL: ' + msg);
  process.exitCode = 1;
}

// ---- navigation (Task 6) ----------------------------------------------------
async function checkNavigation(page) {
  const navProblems = [];
  const state = () => page.evaluate(() => {
    const EC = window.EC;
    const cam = EC.getActiveCamera();
    const t = EC.nav.topCamera;
    const hiddenKinds = ['ceiling', 'beam', 'lightStrip'];
    const vis = [];
    EC.api.root.hall.traverse((o) => { if (hiddenKinds.includes(o.userData.kind)) vis.push(o.visible); });
    const btn = (m) => document.querySelector('#toolbar [data-mode="' + m + '"]');
    return {
      mode: EC.mode,
      ortho: !!cam.isOrthographicCamera,
      pos: { x: cam.position.x, y: cam.position.y, z: cam.position.z },
      topSpan: t.right - t.left,
      topCentre: { x: t.position.x, z: t.position.z },
      ceilingVisible: vis.length ? vis.every(Boolean) : null,
      ceilingHidden: vis.length ? vis.every((v) => !v) : null,
      walkActive: btn('walk').classList.contains('active') && btn('walk').getAttribute('aria-pressed') === 'true',
      topActive: btn('top').classList.contains('active') && btn('top').getAttribute('aria-pressed') === 'true',
      loop: EC.nav.loopRunning(),
      raf: window.__raf
    };
  });

  // Top view
  await page.evaluate(() => window.EC.setMode('top'));
  let s = await state();
  if (s.mode !== 'top') navProblems.push('setMode(top): EC.mode=' + s.mode);
  if (!s.ortho) navProblems.push('top view camera is not orthographic');
  if (!s.ceilingHidden) navProblems.push('ceiling/beams/strips visible in top view');
  if (!s.topActive || s.walkActive) navProblems.push('toolbar does not mark "Dall\'alto" as active');
  await page.screenshot({ path: topPath });
  console.log('top view: ' + topPath);

  // Drag pans: dragging right/down moves the camera centre left/up (-x, -z).
  const before = s;
  await page.mouse.move(640, 360);
  await page.mouse.down();
  await page.mouse.move(700, 380, { steps: 4 });
  await page.mouse.move(740, 400, { steps: 4 });
  await page.mouse.up();
  s = await state();
  if (!(s.topCentre.x < before.topCentre.x - 1 && s.topCentre.z < before.topCentre.z - 0.3)) navProblems.push('drag did not pan the top view: ' + JSON.stringify([before.topCentre, s.topCentre]));

  // Wheel zooms in (smaller visible span).
  const spanBefore = s.topSpan;
  await page.mouse.move(640, 360);
  await page.mouse.wheel(0, -400);
  await page.waitForTimeout(50);
  s = await state();
  if (!(s.topSpan < spanBefore * 0.9)) navProblems.push('wheel did not zoom in: span ' + spanBefore + ' -> ' + s.topSpan);

  // Two-finger touch pinch (synthetic pointer events) zooms in further.
  const spanPinch = s.topSpan;
  await page.evaluate(() => {
    const c = document.getElementById('view');
    const ev = (type, id, x, y) => c.dispatchEvent(new PointerEvent(type, {
      pointerId: id, pointerType: 'touch', isPrimary: id === 11, clientX: x, clientY: y, bubbles: true, cancelable: true
    }));
    ev('pointerdown', 11, 540, 360);
    ev('pointerdown', 12, 740, 360);
    for (let i = 1; i <= 5; i++) { ev('pointermove', 11, 540 - i * 20, 360); ev('pointermove', 12, 740 + i * 20, 360); }
    ev('pointerup', 11, 440, 360);
    ev('pointerup', 12, 840, 360);
  });
  s = await state();
  if (!(s.topSpan < spanPinch * 0.75)) navProblems.push('pinch did not zoom in: span ' + spanPinch + ' -> ' + s.topSpan);

  // Mode switching must not leave rAF loops behind.
  await page.evaluate(() => { for (let i = 0; i < 5; i++) { window.EC.setMode('walk'); window.EC.setMode('top'); } });
  const raf0 = (await state()).raf;
  await page.waitForTimeout(500);
  s = await state();
  if (s.loop) navProblems.push('render loop still running in top view');
  if (s.raf - raf0 > 2) navProblems.push('requestAnimationFrame keeps firing while idle: ' + (s.raf - raf0) + ' calls in 500 ms');

  // Walk mode
  await page.evaluate(() => window.EC.setMode('walk'));
  s = await state();
  const start = await page.evaluate(() => window.EC.nav.start);
  if (start.x !== 66 || start.z !== 1) navProblems.push('walk start is not the plan-bottom-left exit (66, 1): ' + JSON.stringify(start));
  const navAgain = await page.evaluate(() => window.EC.initNavigation(document.getElementById('view'), document.getElementById('toolbar')) === window.EC.nav);
  if (!navAgain) navProblems.push('initNavigation called twice did not return the existing EC.nav');
  if (s.mode !== 'walk' || s.ortho) navProblems.push('setMode(walk) did not switch to the perspective camera');
  if (Math.abs(s.pos.y - 1.7) > 1e-6) navProblems.push('walk eye height ' + s.pos.y + ' != 1.7');
  if (Math.abs(s.pos.x - start.x) > 1e-6 || Math.abs(s.pos.z - start.z) > 1e-6) navProblems.push('walk camera not at the start ' + JSON.stringify(start) + ': ' + JSON.stringify(s.pos));
  if (!s.ceilingVisible) navProblems.push('ceiling not restored in walk mode');
  if (!s.walkActive || s.topActive) navProblems.push('toolbar does not mark "Cammina" as active');
  const bad = await page.evaluate(() => { try { window.EC.setMode('fly'); return 'no throw'; } catch (e) { return window.EC.mode; } });
  if (bad !== 'walk') navProblems.push('setMode(fly) should throw and keep the mode: ' + bad);
  await page.screenshot({ path: walkPath });
  console.log('walk view: ' + walkPath);

  // Best effort: real pointer lock + W key (headless may refuse the lock).
  await page.mouse.click(640, 360);
  await page.waitForTimeout(150);
  if (await page.evaluate(() => window.EC.nav.isLocked())) {
    const p0 = (await state()).pos;
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(400);
    await page.keyboard.up('KeyW');
    const p1 = (await state()).pos;
    if (!(p1.z > p0.z + 0.3)) navProblems.push('W did not walk forward (+Z): ' + JSON.stringify([p0, p1]));
    await page.evaluate(() => document.exitPointerLock());
    await page.waitForTimeout(100);
    if ((await state()).loop) navProblems.push('loop still running after pointer lock was released');
    console.log('walk: pointer lock ok, W moved z ' + p0.z.toFixed(2) + ' -> ' + p1.z.toFixed(2));
  } else {
    console.log('walk: pointer lock not granted in this browser; keyboard walk not exercised');
  }
  for (const p of navProblems) fail(p);
}

// ---- wall editor (Task 7) ---------------------------------------------------
async function checkEditor(page) {
  const problems = [];
  const fresh = () => page.evaluate(() => {
    window.EC.state.layout = window.EC.initialLayout();
    window.EC.state.selection = null;
    window.EC.rebuild();
  });
  const wall = (id) => page.evaluate((wid) => {
    const w = window.EC.state.layout.walls.find((x) => x.id === wid);
    return w ? Object.assign({ len: Math.hypot(w.x2 - w.x1, w.z2 - w.z1) }, w) : null;
  }, id);
  const info = () => page.evaluate(() => {
    const EC = window.EC;
    const t = EC.nav.topCamera;
    let meshes = 0;
    EC.api.root.stands.traverse((o) => { if (o.isMesh && o.userData.kind === 'standWall') meshes++; });
    const vis = (sel) => { const el = document.querySelector(sel); if (!el || el.hidden) return false; const r = el.getBoundingClientRect(); return getComputedStyle(el).display !== 'none' && r.width > 0 && r.height > 0; };
    return {
      count: EC.state.layout.walls.length,
      meshes,
      selection: EC.state.selection,
      snapOn: EC.state.snapOn,
      centre: { x: t.position.x, z: t.position.z },
      pxPerM: document.getElementById('view').clientWidth / (t.right - t.left),
      toolVisible: vis('#toolbar [data-tool="walls"]'),
      panelVisible: vis('#editor-panel'),
      toolActive: !!EC.editor && EC.editor.isActive()
    };
  });
  // Screen (client) position of a world point on the wall top in the active camera.
  const screenOf = (x, z) => page.evaluate(([px, pz]) => {
    const EC = window.EC;
    const v = new THREE.Vector3(px, EC.CONFIG.wallHeight, pz).project(EC.getActiveCamera());
    const r = document.getElementById('view').getBoundingClientRect();
    return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
  }, [x, z]);
  const drag = async (from, dx, dy) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 5 });
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 5 });
    await page.mouse.up();
  };

  const api = await page.evaluate(() => {
    const e = window.EC.editor;
    return !!e && ['moveWall', 'stretchWall', 'rotateWall', 'deleteWall', 'addWall'].every((k) => typeof e[k] === 'function');
  });
  if (!api) { fail('EC.editor API missing (moveWall, stretchWall, rotateWall, deleteWall, addWall)'); return; }

  // ---- brief Step 1: programmatic API ----
  await fresh();
  const r = await page.evaluate(() => {
    const EC = window.EC;
    const H = EC.CONFIG.hall;
    const L = EC.state.layout;
    const get = (id) => EC.state.layout.walls.find((w) => w.id === id);
    const len = (w) => Math.hypot(w.x2 - w.x1, w.z2 - w.z1);
    const inHall = (w) => [w.x1, w.x2].every((x) => x >= 0 && x <= H.length) && [w.z1, w.z2].every((z) => z >= 0 && z <= H.width);
    const out = { problems: [] };
    const id = L.walls[0].id;

    const moved = EC.editor.moveWall(id, 100, 100);
    if (typeof moved !== 'boolean') out.problems.push('moveWall did not return a boolean');
    if (!inHall(get(id))) out.problems.push('moveWall(100,100) left the wall outside the hall: ' + JSON.stringify(get(id)));

    const w = get(id);
    const n0 = EC.state.layout.walls.length;
    const len0 = len(w);
    const ok = EC.editor.stretchWall(id, 2, w.x1, w.z1);
    if (ok !== false) out.problems.push('stretchWall onto the other endpoint returned ' + ok);
    if (EC.state.layout.walls.length !== n0 || Math.abs(len(get(id)) - len0) > 1e-9) out.problems.push('rejected stretch changed the layout');

    if (EC.editor.deleteWall(id) !== true || EC.state.layout.walls.length !== n0 - 1 || get(id)) out.problems.push('deleteWall did not remove exactly one wall');
    if (EC.editor.deleteWall('no-such-wall') !== false) out.problems.push('deleteWall(unknown) did not return false');

    const n1 = EC.state.layout.walls.length;
    const before = new Set(EC.state.layout.walls.map((x) => x.id));
    if (EC.editor.addWall('s2', 30, 3) !== true) out.problems.push('addWall did not return true');
    const added = EC.state.layout.walls.filter((x) => !before.has(x.id));
    if (EC.state.layout.walls.length !== n1 + 1 || added.length !== 1) out.problems.push('addWall did not add exactly one wall');
    else if (Math.abs(len(added[0]) - 3) > 1e-9) out.problems.push('added wall length ' + len(added[0]) + ' != 3');

    if (EC.editor.rotateWall('s3-w1', 90) !== true) out.problems.push('rotateWall(90) returned false');
    if (EC.editor.rotateWall('no-such-wall', 15) !== false) out.problems.push('rotateWall(unknown) did not return false');

    let meshes = 0;
    EC.api.root.stands.traverse((o) => { if (o.isMesh && o.userData.kind === 'standWall') meshes++; });
    if (meshes !== EC.state.layout.walls.length) out.problems.push('meshes ' + meshes + ' != walls ' + EC.state.layout.walls.length + ' after API edits (rebuild not called?)');
    return out;
  });
  problems.push(...r.problems);

  // ---- tool UI ----
  await fresh();
  await page.evaluate(() => window.EC.setMode('walk'));
  let s = await info();
  if (s.toolVisible) problems.push('"Pareti" visible in walk mode');
  // Click "Dall'alto" twice: the second click resets the earlier pan/zoom.
  await page.click('#toolbar [data-mode="top"]');
  await page.click('#toolbar [data-mode="top"]');
  s = await info();
  if (!s.toolVisible) problems.push('"Pareti" not visible in top view');
  if (s.toolActive || s.panelVisible) problems.push('wall tool active before "Pareti" was clicked');
  await page.click('#toolbar [data-tool="walls"]');
  s = await info();
  if (!s.toolActive || !s.panelVisible) problems.push('"Pareti" did not activate the tool and show its panel');

  // Panning on empty floor still works with the tool active.
  const c0 = s.centre;
  await drag({ x: 640, y: 40 }, 40, 0);
  s = await info();
  if (!(s.centre.x < c0.x - 0.5)) problems.push('drag on empty floor did not pan with the tool active');
  if (s.selection !== null) problems.push('drag on empty floor selected something: ' + JSON.stringify(s.selection));
  await page.click('#toolbar [data-mode="top"]'); // reset view

  // Zoom towards the wall so the 5 cm panel spans a few pixels.
  const target = 's5-w2';
  let w0 = await wall(target);
  let mid = await screenOf((w0.x1 + w0.x2) / 2, (w0.z1 + w0.z2) / 2);
  await page.mouse.move(mid.x, mid.y);
  await page.mouse.wheel(0, -400);
  await page.mouse.wheel(0, -400);
  await page.waitForTimeout(50);
  mid = await screenOf((w0.x1 + w0.x2) / 2, (w0.z1 + w0.z2) / 2);
  const pick = await page.evaluate(([x, y]) => window.EC.editor.pickAt(x, y), [mid.x, mid.y]);
  if (!pick || pick.wallId !== target || pick.via !== 'raycast') problems.push('pickAt the wall midpoint (under its lantern) did not raycast the wall: ' + JSON.stringify(pick));

  // Real mouse drag of the wall body.
  s = await info();
  const centreBefore = s.centre;
  const DX = 80;
  await drag(mid, DX, 0);
  s = await info();
  const w1 = await wall(target);
  const expect = DX / s.pxPerM;
  if (!s.selection || s.selection.id !== target) problems.push('dragging the wall did not select it: ' + JSON.stringify(s.selection));
  if (!(Math.abs(w1.x1 - w0.x1 - expect) <= 0.15 && Math.abs(w1.x2 - w0.x2 - expect) <= 0.15)) problems.push('wall drag moved x by ' + (w1.x1 - w0.x1) + ', expected about ' + expect.toFixed(2));
  if (Math.abs(w1.z1 - w0.z1) > 0.051 || Math.abs(w1.z2 - w0.z2) > 0.051) problems.push('wall drag moved z: ' + JSON.stringify([w0, w1]));
  if (Math.abs(w1.len - w0.len) > 1e-9) problems.push('wall drag changed the length');
  if (Math.abs(s.centre.x - centreBefore.x) > 1e-9 || Math.abs(s.centre.z - centreBefore.z) > 1e-9) problems.push('top view panned while dragging a wall: ' + JSON.stringify([centreBefore, s.centre]));
  if (s.meshes !== s.count) problems.push('selection overlay counted as wall meshes: ' + s.meshes + ' != ' + s.count);
  console.log('editor drag: ' + target + ' x ' + w0.x1 + ' -> ' + w1.x1 + ' (expected +' + expect.toFixed(2) + '), view centre unchanged');
  await page.screenshot({ path: editPath });
  console.log('editor (selected wall with handles): ' + editPath);

  // Drag the endpoint-2 handle down: the wall gets longer, endpoint 1 stays.
  const e2 = await screenOf(w1.x2, w1.z2);
  await drag(e2, 0, 60);
  const w2 = await wall(target);
  s = await info();
  if (!(w2.z2 > w1.z2 + 0.5) || w2.x1 !== w1.x1 || w2.z1 !== w1.z1) problems.push('endpoint handle drag did not stretch: ' + JSON.stringify([w1, w2]));
  if (Math.abs(s.centre.x - centreBefore.x) > 1e-9) problems.push('top view panned while stretching');

  // Rotate handle drag: the wall turns, in 15 degree steps (snap on).
  const rot = await page.evaluate(() => window.EC.editor.handleScreenPositions());
  if (!rot || !rot.rotate) problems.push('no rotate handle position');
  else {
    const ang = (w) => Math.atan2(w.z2 - w.z1, w.x2 - w.x1) * 180 / Math.PI;
    const a0 = ang(w2);
    const ctr = await screenOf((w2.x1 + w2.x2) / 2, (w2.z1 + w2.z2) / 2);
    // Swing the handle a quarter turn around the centre.
    const vx = rot.rotate.x - ctr.x;
    const vy = rot.rotate.y - ctr.y;
    await drag(rot.rotate, (-vy) - vx, vx - vy);
    const w3 = await wall(target);
    const d = Math.abs(((ang(w3) - a0) % 180 + 180) % 180);
    if (!(d > 80 && d < 100)) problems.push('rotate handle quarter turn rotated by ' + d + ' degrees');
  }

  // R key: +15 degrees about the centre.
  const wr0 = await wall(target);
  await page.keyboard.press('KeyR');
  const wr1 = await wall(target);
  const turn = (Math.atan2(wr1.z2 - wr1.z1, wr1.x2 - wr1.x1) - Math.atan2(wr0.z2 - wr0.z1, wr0.x2 - wr0.x1)) * 180 / Math.PI;
  const turnN = ((turn % 360) + 540) % 360 - 180;
  if (!(Math.abs(Math.abs(turnN) - 15) < 2.5)) problems.push('R rotated by ' + turnN + ' degrees, expected 15');

  // Snap checkbox drives EC.state.snapOn.
  await page.click('#snap-toggle');
  s = await info();
  if (s.snapOn !== false) problems.push('"Snap" checkbox did not turn snapping off');
  await page.click('#snap-toggle');
  s = await info();
  if (s.snapOn !== true) problems.push('"Snap" checkbox did not turn snapping back on');

  // Canc / Delete removes the selected wall.
  const n0 = s.count;
  await page.keyboard.press('Delete');
  s = await info();
  if (s.count !== n0 - 1 || (await wall(target))) problems.push('Delete did not remove the selected wall');
  if (s.selection !== null) problems.push('selection not cleared after delete');

  // "Aggiungi parete": 3 m wall at the view centre, selected.
  await page.click('#add-wall');
  s = await info();
  const added = s.selection && (await wall(s.selection.id));
  if (s.count !== n0 || !added) problems.push('"Aggiungi parete" did not add and select a wall');
  else {
    if (Math.abs(added.len - 3) > 1e-9) problems.push('added wall length ' + added.len + ' != 3');
    if (Math.hypot((added.x1 + added.x2) / 2 - s.centre.x, (added.z1 + added.z2) / 2 - s.centre.z) > 0.2) problems.push('added wall not at the view centre');
  }
  await page.screenshot({ path: editAfterPath });
  console.log('editor (after stretch/rotate/delete/add): ' + editAfterPath);

  // Walk mode hides the tool and ignores editor keys.
  await page.evaluate(() => window.EC.setMode('walk'));
  s = await info();
  if (s.toolVisible || s.panelVisible) problems.push('wall tool still visible in walk mode');
  const nw = s.count;
  await page.keyboard.press('Delete');
  if ((await info()).count !== nw) problems.push('Delete removed a wall in walk mode');

  // The layout must still be valid.
  const v = await page.evaluate(() => {
    const EC = window.EC;
    const H = EC.CONFIG.hall;
    const bad = EC.state.layout.walls.filter((w) => EC.isDegenerate(w) || ![w.x1, w.x2].every((x) => x >= 0 && x <= H.length) || ![w.z1, w.z2].every((z) => z >= 0 && z <= H.width));
    return { ok: EC.parseLayout(EC.serialize(EC.state.layout)).ok, bad: bad.length };
  });
  if (!v.ok || v.bad) problems.push('layout invalid after editing: ' + JSON.stringify(v));
  for (const p of problems) fail(p);
}

// ---- wall editor rulings: no rebuild without change, keys ignored mid-drag --
async function checkWallDragRulings(page) {
  const problems = [];
  await page.evaluate(() => {
    const EC = window.EC;
    EC.state.layout = EC.initialLayout();
    EC.state.selection = null;
    EC.rebuild();
  });
  await page.click('#toolbar [data-mode="top"]');
  await page.click('#toolbar [data-mode="top"]');
  if (!(await page.evaluate(() => window.EC.editor.isActive()))) await page.click('#toolbar [data-tool="walls"]');
  const r = await page.evaluate(() => {
    const EC = window.EC;
    const c = document.getElementById('view');
    const w0 = Object.assign({}, EC.state.layout.walls.find((w) => w.id === 's4-w2'));
    const v = new THREE.Vector3((w0.x1 + w0.x2) / 2, EC.CONFIG.wallHeight, (w0.z1 + w0.z2) / 2).project(EC.getActiveCamera());
    const rect = c.getBoundingClientRect();
    const x = rect.left + (v.x + 1) / 2 * rect.width;
    const y = rect.top + (1 - v.y) / 2 * rect.height;
    const ev = (type, px, py) => c.dispatchEvent(new PointerEvent(type, {
      pointerId: 21, pointerType: 'mouse', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1,
      clientX: px, clientY: py, bubbles: true, cancelable: true
    }));
    const orig = EC.rebuild;
    let n = 0;
    EC.rebuild = function () { n++; return orig.apply(this, arguments); };
    try {
      ev('pointerdown', x, y);
      ev('pointermove', x + 20, y);
      ev('pointermove', x + 40, y);
      const afterMove = n;
      const w1 = Object.assign({}, EC.state.layout.walls.find((w) => w.id === 's4-w2'));
      ev('pointermove', x + 40, y);
      ev('pointermove', x + 40, y);
      ev('pointermove', x + 40, y);
      const sameSpot = n - afterMove;
      const count = EC.state.layout.walls.length;
      document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR', key: 'r', bubbles: true, cancelable: true }));
      document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Delete', key: 'Delete', bubbles: true, cancelable: true }));
      const w2 = EC.state.layout.walls.find((w) => w.id === 's4-w2');
      const keysChanged = !w2 || EC.state.layout.walls.length !== count || ['x1', 'z1', 'x2', 'z2'].some((k) => w2[k] !== w1[k]);
      ev('pointerup', x + 40, y);
      return { afterMove, sameSpot, keysChanged, moved: w1.x1 !== w0.x1 };
    } finally {
      EC.rebuild = orig;
    }
  });
  if (!r.moved || r.afterMove < 1) problems.push('synthetic wall drag did not move the wall: ' + JSON.stringify(r));
  if (r.sameSpot !== 0) problems.push('wall drag rebuilt ' + r.sameSpot + ' times without any change in the wall coordinates');
  if (r.keysChanged) problems.push('R / Delete changed the wall during a wall drag');
  await page.click('#toolbar [data-tool="walls"]'); // tool off again
  for (const p of problems) fail(p);
}

// ---- wall joints ("punti d'incontro") -----------------------------------------
async function checkWallJoints(page) {
  const problems = [];
  const has = await page.evaluate(() => {
    const e = window.EC.editor;
    return !!e && ['linkWalls', 'unlinkWall', 'autoLinkWall', 'jointScreenPositions', 'candidateScreenPositions'].every((k) => typeof e[k] === 'function');
  });
  if (!has) { fail('EC.editor joint API missing (linkWalls, unlinkWall, autoLinkWall, jointScreenPositions, candidateScreenPositions)'); return; }

  // Initial layout plus extra walls; warnings refreshed.
  const setup = (extra) => page.evaluate((ws) => {
    const EC = window.EC;
    const l = EC.initialLayout();
    l.walls.push(...(ws || []));
    EC.state.layout = l;
    EC.state.selection = null;
    EC.rebuild();
    EC.refreshWarnings();
  }, extra);
  const wall = (id) => page.evaluate((wid) => {
    const w = window.EC.state.layout.walls.find((x) => x.id === wid);
    return w ? Object.assign({}, w) : null;
  }, id);
  const screenOf = (x, z) => page.evaluate(([px, pz]) => {
    const EC = window.EC;
    const v = new THREE.Vector3(px, EC.CONFIG.wallHeight, pz).project(EC.getActiveCamera());
    const r = document.getElementById('view').getBoundingClientRect();
    return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
  }, [x, z]);
  const dragTo = async (from, to) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 5 });
    await page.mouse.move(to.x, to.y, { steps: 5 });
    await page.mouse.up();
  };
  const near = (p, q, eps) => Math.abs(p.x - q.x) <= eps && Math.abs(p.z - q.z) <= eps;
  const e1 = (w) => ({ x: w.x1, z: w.z1 });
  const e2 = (w) => ({ x: w.x2, z: w.z2 });
  const gapCount = () => page.evaluate(() => [...document.querySelectorAll('#warnings-list li')].filter((li) => li.textContent.startsWith('Passaggio')).length);

  // ---- API: autoLink, stretch / move propagation, delete, unlink ----
  // n (stand s2) touches the s1 corner (9.7, 6.7) and the s2 corner (12.6, 6.7).
  await setup([{ id: 's2-w9', standId: 's2', x1: 9.7, z1: 6.7, x2: 12.6, z2: 6.7 }]);
  if ((await gapCount()) !== 1) problems.push('touching walls of s1 and s2 without a joint should give one "Passaggio" warning, got ' + (await gapCount()));
  const api = await page.evaluate(() => {
    const EC = window.EC;
    const ed = EC.editor;
    const get = (id) => Object.assign({}, EC.state.layout.walls.find((w) => w.id === id));
    const out = {};
    out.cands = EC.editorCore.linkCandidates(EC.state.layout).length;
    out.links = ed.autoLinkWall('s2-w9');
    out.n = get('s2-w9');
    out.c1 = get('s1-w1');
    out.c2 = get('s2-w1');
    out.candsAfter = EC.editorCore.linkCandidates(EC.state.layout).length;
    out.again = ed.autoLinkWall('s2-w9');
    return out;
  });
  if (api.links !== 2) problems.push('autoLinkWall on a wall touching two corners returned ' + api.links + ', expected 2');
  if (api.again !== 0) problems.push('a second autoLinkWall returned ' + api.again + ', expected 0');
  if (!(api.n.j1 && api.n.j1 === api.c1.j2)) problems.push('s2-w9.e1 not joined to the s1 corner: ' + JSON.stringify([api.n, api.c1]));
  if (!(api.n.j2 && api.n.j2 === api.c2.j1)) problems.push('s2-w9.e2 not joined to the s2 corner: ' + JSON.stringify([api.n, api.c2]));
  if (!(api.cands >= 2) || api.candsAfter !== 0) problems.push('hollow candidates before/after linking: ' + api.cands + ' / ' + api.candsAfter);
  if ((await gapCount()) !== 0) problems.push('jointed walls of different stands still give a "Passaggio" warning: ' + (await gapCount()));

  const prop = await page.evaluate(() => {
    const EC = window.EC;
    const ed = EC.editor;
    const get = (id) => Object.assign({}, EC.state.layout.walls.find((w) => w.id === id));
    const out = {};
    out.stretch = ed.stretchWall('s2-w9', 1, 9.7, 5.5);
    out.a = [get('s2-w9'), get('s1-w1'), get('s1-w2')];
    out.move = ed.moveWall('s2-w9', 0, 1);
    out.b = [get('s2-w9'), get('s1-w1'), get('s1-w2'), get('s2-w1'), get('s2-w4')];
    out.bad = ed.stretchWall('s1-w1', 2, 9.7, 12.8); // collapses s1-w2: rejected
    out.badSame = JSON.stringify(EC.state.layout.walls.find((w) => w.id === 's1-w2')) === JSON.stringify(out.b[2]);
    out.del = ed.deleteWall('s1-w1');
    out.c = [get('s2-w9'), get('s1-w2'), get('s1-w4')];
    out.members = EC.editorCore.jointMembers(EC.state.layout, out.c[0].j1).length;
    out.unlink = ed.unlinkWall('s2-w9');
    out.d = [get('s2-w9'), get('s2-w1'), get('s2-w4')];
    out.unlinkAgain = ed.unlinkWall('s2-w9');
    out.relink = ed.linkWalls('s2-w9', 2, 's2-w1', 1);
    out.e = [get('s2-w9'), get('s2-w1')];
    return out;
  });
  {
    const [n, w1, w2] = prop.a;
    if (prop.stretch !== true || !near(e1(n), { x: 9.7, z: 5.5 }, 1e-9) || !near(e2(w1), e1(n), 1e-9) || !near(e1(w2), e1(n), 1e-9)) problems.push('stretchWall of a joined endpoint did not move every wall of the joint: ' + JSON.stringify(prop.a));
  }
  {
    const [n, w1, w2, s21, s24] = prop.b;
    if (prop.move !== true || !near(e1(n), { x: 9.7, z: 6.5 }, 1e-9)) problems.push('moveWall did not move the wall: ' + JSON.stringify(n));
    if (!near(e2(w1), e1(n), 1e-9) || !near(e1(w2), e1(n), 1e-9)) problems.push('moveWall did not pull the s1 walls of its joint: ' + JSON.stringify(prop.b));
    if (!near(e1(s21), e2(n), 1e-9) || !near(e2(s24), e2(n), 1e-9)) problems.push('moveWall did not pull the s2 walls of its joint: ' + JSON.stringify(prop.b));
  }
  if (prop.bad !== false || !prop.badSame) problems.push('a stretch collapsing a linked wall was not rejected cleanly');
  {
    const [n, w2, w4] = prop.c;
    if (prop.del !== true || prop.members !== 2) problems.push('deleteWall left the 3-member joint with ' + prop.members + ' members');
    if (w4.j2 !== undefined) problems.push('deleteWall did not dissolve the 2-member corner joint of s1-w4: ' + JSON.stringify(w4));
    if (!(n.j1 && n.j1 === w2.j1)) problems.push('deleteWall broke the remaining joint: ' + JSON.stringify(prop.c));
  }
  {
    const [n, s21, s24] = prop.d;
    if (prop.unlink !== true || n.j1 !== undefined || n.j2 !== undefined) problems.push('unlinkWall did not detach the wall: ' + JSON.stringify(n));
    if (!(s21.j1 && s21.j1 === s24.j2)) problems.push('unlinkWall broke the s2 corner joint: ' + JSON.stringify(prop.d));
    if (prop.unlinkAgain !== false) problems.push('unlinkWall on an unlinked wall returned ' + prop.unlinkAgain);
    if (prop.relink !== true || !(prop.e[0].j2 && prop.e[0].j2 === prop.e[1].j1)) problems.push('linkWalls did not join two endpoints: ' + JSON.stringify(prop.e));
  }

  // ---- save / load keep the joints ----
  const saved = await page.evaluate(() => {
    const EC = window.EC;
    const canon = () => JSON.stringify(EC.state.layout.walls.map((w) => Object.keys(w).sort().map((k) => k + ':' + w[k]).join(',')));
    const before = canon();
    EC.files.save();
    const stored = JSON.parse(localStorage.getItem(EC.STORAGE_KEY));
    EC.editor.unlinkWall('s2-w9');
    const loaded = EC.files.load(true);
    const after = canon();
    return { loaded, same: before === after, storedJoints: stored.walls.filter((w) => w.j1 || w.j2).length };
  });
  if (!saved.loaded || !saved.same) problems.push('Salva / Carica lost the joints: ' + JSON.stringify(saved));
  if (!(saved.storedJoints >= 36)) problems.push('saved layout carries only ' + saved.storedJoints + ' walls with joints');

  // ---- Pareti tool: overlay, buttons, status ----
  await setup([{ id: 's2-w9', standId: 's2', x1: 9.7, z1: 6.7, x2: 12.6, z2: 6.7 }]);
  await page.click('#toolbar [data-mode="top"]');
  await page.click('#toolbar [data-mode="top"]');
  if (await page.evaluate(() => window.EC.editor.isActive())) await page.click('#toolbar [data-tool="walls"]');
  const overlayOff = await page.evaluate(() => {
    const EC = window.EC;
    EC.api.render();
    const g = EC.api.scene.getObjectByName('jointOverlay');
    return g ? { visible: g.visible } : null;
  });
  if (!overlayOff) problems.push('no "jointOverlay" group in the scene');
  else if (overlayOff.visible) problems.push('joint markers visible with the Pareti tool off');
  await page.click('#toolbar [data-tool="walls"]');
  const overlay = await page.evaluate(() => {
    const EC = window.EC;
    EC.api.render();
    const g = EC.api.scene.getObjectByName('jointOverlay');
    const kinds = {};
    let standWall = 0;
    g.traverse((o) => { if (o.userData.marker) kinds[o.userData.marker] = (kinds[o.userData.marker] || 0) + 1; if (o.userData.kind === 'standWall') standWall++; });
    let meshes = 0;
    EC.api.root.stands.traverse((o) => { if (o.isMesh && o.userData.kind === 'standWall') meshes++; });
    return { visible: g.visible, kinds, standWall, meshes, walls: EC.state.layout.walls.length, joints: EC.editor.jointScreenPositions().length, cands: EC.editor.candidateScreenPositions().length, selection: EC.state.selection };
  });
  if (!overlay.visible) problems.push('joint markers hidden with the Pareti tool on and no selection');
  if (overlay.kinds.joint !== 36 || overlay.joints !== 36) problems.push('expected 36 joint markers, got ' + JSON.stringify(overlay));
  if (!(overlay.kinds.candidate >= 2) || !(overlay.cands >= 2)) problems.push('expected hollow candidate markers at the touching ends of s2-w9: ' + JSON.stringify(overlay));
  if (overlay.standWall || overlay.meshes !== overlay.walls) problems.push('joint markers counted as walls: ' + JSON.stringify(overlay));

  // Buttons and Italian status (textContent).
  const btn = await page.evaluate(() => {
    const EC = window.EC;
    const st = () => document.getElementById('wall-status').textContent;
    const out = {};
    out.disabled = [document.getElementById('link-wall').disabled, document.getElementById('unlink-wall').disabled];
    EC.editor.select('s2-w9');
    document.getElementById('link-wall').click();
    out.linked = st();
    const n = EC.state.layout.walls.find((w) => w.id === 's2-w9');
    out.n = Object.assign({}, n);
    document.getElementById('link-wall').click();
    out.none = st();
    document.getElementById('unlink-wall').click();
    out.unlinked = st();
    out.after = Object.assign({}, EC.state.layout.walls.find((w) => w.id === 's2-w9'));
    EC.editor.select(null);
    return out;
  });
  if (!(btn.disabled[0] && btn.disabled[1])) problems.push('Collega / Scollega enabled without a selected wall');
  if (!/Collegati 2 punti/.test(btn.linked) || !btn.n.j1 || !btn.n.j2) problems.push('"Collega" did not link both ends: ' + JSON.stringify(btn));
  if (btn.none !== 'Nessun muro vicino da collegare') problems.push('"Collega" with nothing left to link said: ' + btn.none);
  if (!/scollegat/i.test(btn.unlinked) || btn.after.j1 || btn.after.j2) problems.push('"Scollega" did not unlink: ' + JSON.stringify(btn));

  // ---- real mouse drag of a joint node moves both walls ----
  await setup([]);
  await page.click('#toolbar [data-mode="top"]');
  await page.click('#toolbar [data-mode="top"]'); // reset view, tool stays on
  const corner = { x: 26.2 + 3.9, z: 6.7 }; // s4 corner 2 (j-s4-2): s4-w1.e2 + s4-w2.e1
  let cs = await screenOf(corner.x, corner.z);
  await page.mouse.move(cs.x, cs.y);
  await page.mouse.wheel(0, -400);
  await page.mouse.wheel(0, -400);
  await page.waitForTimeout(50);
  const node = await page.evaluate(() => window.EC.editor.jointScreenPositions().find((j) => j.id === 'j-s4-2'));
  const ppm = await page.evaluate(() => { const t = window.EC.nav.topCamera; return document.getElementById('view').clientWidth * t.zoom / (t.right - t.left); });
  if (!node) problems.push('no screen position for joint j-s4-2');
  else {
    const DX = 60;
    const DY = -45;
    await dragTo(node, { x: node.x + DX, y: node.y + DY });
    const a = await wall('s4-w1');
    const b = await wall('s4-w2');
    const want = { x: corner.x + DX / ppm, z: corner.z + DY / ppm };
    if (!near(e2(a), want, 0.15) || !near(e1(b), e2(a), 1e-9)) problems.push('dragging joint node j-s4-2 did not move both walls: ' + JSON.stringify({ a, b, want }));
    if (!near(e1(a), { x: 26.2, z: 6.7 }, 1e-9) || !near(e2(b), { x: 30.1, z: 12.8 }, 1e-9)) problems.push('joint drag moved the far ends: ' + JSON.stringify([a, b]));
    const sel = await page.evaluate(() => window.EC.state.selection);
    console.log('joint drag: j-s4-2 ' + JSON.stringify(corner) + ' -> ' + JSON.stringify(e2(a)) + ', selection ' + JSON.stringify(sel));
  }

  // No rebuild while a joint drag step changes nothing (all walls compared).
  const still = await page.evaluate(() => {
    const EC = window.EC;
    const c = document.getElementById('view');
    const j = EC.editor.jointScreenPositions().find((p) => p.id === 'j-s4-3');
    const ev = (type, px, py) => c.dispatchEvent(new PointerEvent(type, {
      pointerId: 31, pointerType: 'mouse', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1,
      clientX: px, clientY: py, bubbles: true, cancelable: true
    }));
    const orig = EC.rebuild;
    let n = 0;
    EC.rebuild = function () { n++; return orig.apply(this, arguments); };
    try {
      const w0 = JSON.stringify(EC.state.layout.walls.find((w) => w.id === 's4-w3'));
      ev('pointerdown', j.x, j.y);
      ev('pointermove', j.x + 25, j.y);
      ev('pointermove', j.x + 50, j.y);
      const afterMove = n;
      ev('pointermove', j.x + 50, j.y);
      ev('pointermove', j.x + 50, j.y);
      const same = n - afterMove;
      ev('pointerup', j.x + 50, j.y);
      return { afterMove, same, moved: JSON.stringify(EC.state.layout.walls.find((w) => w.id === 's4-w3')) !== w0 };
    } finally {
      EC.rebuild = orig;
    }
  });
  if (!still.moved || still.afterMove < 1) problems.push('synthetic joint drag did not move s4-w3: ' + JSON.stringify(still));
  if (still.same !== 0) problems.push('joint drag rebuilt ' + still.same + ' times without any change');

  // ---- real drag of an endpoint onto another wall's endpoint links them ----
  // Free wall f (stand s10) near s4; drag its end 2 next to s4 corner 1.
  await setup([{ id: 's10-w1', standId: 's10', x1: 22.5, z1: 4.5, x2: 25.5, z2: 4.5 }]);
  await page.click('#toolbar [data-mode="top"]');
  await page.click('#toolbar [data-mode="top"]'); // reset view
  cs = await screenOf(25.5, 5.5);
  await page.mouse.move(cs.x, cs.y);
  await page.mouse.wheel(0, -400);
  await page.mouse.wheel(0, -400);
  await page.waitForTimeout(50);
  await page.evaluate(() => window.EC.editor.select('s10-w1'));
  const hp = await page.evaluate(() => window.EC.editor.handleScreenPositions());
  const target = await screenOf(26.2 + 0.12, 6.7 + 0.1); // 0.16 m from the corner
  if (!hp) problems.push('no handles for the selected free wall');
  else {
    await dragTo(hp.e2, target);
    const f = await wall('s10-w1');
    const w1 = await wall('s4-w1');
    const members = await page.evaluate((j) => window.EC.editorCore.jointMembers(window.EC.state.layout, j).length, f.j2 || '');
    const status = await page.evaluate(() => document.getElementById('wall-status').textContent);
    if (!(f.j2 && f.j2 === w1.j1 && members === 3)) problems.push('dropping an endpoint near a corner did not join its joint: ' + JSON.stringify({ f, w1, members }));
    if (!near(e2(f), { x: 26.2, z: 6.7 }, 1e-9)) problems.push('dropped endpoint did not snap onto the corner: ' + JSON.stringify(f));
    if (!/Collegat/.test(status)) problems.push('no status after the automatic link: ' + JSON.stringify(status));
    console.log('endpoint drop: s10-w1.e2 -> ' + JSON.stringify(e2(f)) + ' joint ' + f.j2 + ' (' + members + ' members), status "' + status + '"');
  }

  // ---- screenshot: joints (filled) and a hollow candidate ----
  await setup([{ id: 's2-w9', standId: 's2', x1: 9.7, z1: 6.7, x2: 12.6, z2: 6.7 }]);
  await page.evaluate(() => window.EC.editor.linkWalls('s2-w9', 1, 's1-w1', 2));
  await page.click('#toolbar [data-mode="top"]');
  await page.click('#toolbar [data-mode="top"]');
  cs = await screenOf(11.2, 9.75);
  await page.mouse.move(cs.x, cs.y);
  await page.mouse.wheel(0, -400);
  await page.mouse.wheel(0, -300);
  await page.waitForTimeout(50);
  const shot = await page.evaluate(() => ({ joints: window.EC.editor.jointScreenPositions().length, cands: window.EC.editor.candidateScreenPositions().length }));
  if (shot.cands < 1) problems.push('screenshot scene has no hollow candidate marker');
  await page.screenshot({ path: jointsPath });
  console.log('joints (top view, ' + shot.joints + ' joints, ' + shot.cands + ' hollow candidate(s)): ' + jointsPath);

  await page.click('#toolbar [data-tool="walls"]'); // tool off again
  await setup([]);
  for (const p of problems) fail(p);
}

// ---- electrical boards (Task 8) ---------------------------------------------
async function checkBoards(page) {
  const problems = [];
  const api = await page.evaluate(() => {
    const e = window.EC.editor;
    return !!e && ['addBoard', 'moveBoard', 'deleteBoard', 'setBoardSize'].every((k) => typeof e[k] === 'function');
  });
  if (!api) { fail('EC.editor board API missing (addBoard, moveBoard, deleteBoard, setBoardSize)'); return; }

  const fresh = () => page.evaluate(() => {
    const EC = window.EC;
    EC.state.layout = EC.initialLayout();
    EC.state.selection = null;
    EC.editor.setMainUnlocked(false);
    EC.rebuild();
  });
  const board = (id) => page.evaluate((bid) => {
    const b = window.EC.state.layout.boards.find((x) => x.id === bid);
    return b ? Object.assign({}, b) : null;
  }, id);
  const info = () => page.evaluate(() => {
    const EC = window.EC;
    const t = EC.nav.topCamera;
    const meshes = [];
    EC.api.root.boards.traverse((o) => { if (o.isMesh && o.userData.kind === 'board') meshes.push(o.userData.boardId); });
    const vis = (sel) => { const el = document.querySelector(sel); if (!el || el.hidden) return false; const r = el.getBoundingClientRect(); return getComputedStyle(el).display !== 'none' && r.width > 0 && r.height > 0; };
    const label = document.getElementById('board-label');
    const lr = label ? label.getBoundingClientRect() : null;
    return {
      count: EC.state.layout.boards.length,
      meshes,
      selection: EC.state.selection,
      centre: { x: t.position.x, z: t.position.z },
      pxPerM: document.getElementById('view').clientWidth / (t.right - t.left),
      toolVisible: vis('#toolbar [data-tool="boards"]'),
      panelVisible: vis('#boards-panel'),
      boardsActive: EC.editor.isBoardsActive(),
      wallsActive: EC.editor.isActive(),
      labelVisible: vis('#board-label'),
      labelText: label ? label.textContent : null,
      labelRect: lr ? { x: lr.left + lr.width / 2, y: lr.bottom } : null,
      list: Array.from(document.querySelectorAll('#board-list [data-board-id]')).map((el) => el.getAttribute('data-board-id'))
    };
  });
  const screenOf = (x, z, y) => page.evaluate(([px, pz, py]) => {
    const EC = window.EC;
    const v = new THREE.Vector3(px, py, pz).project(EC.getActiveCamera());
    const r = document.getElementById('view').getBoundingClientRect();
    return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
  }, [x, z, y === undefined ? 0 : y]);

  // ---- brief Step 1: programmatic API ----
  await fresh();
  const r = await page.evaluate(() => {
    const EC = window.EC;
    const H = EC.CONFIG.hall;
    const S = EC.CONFIG.boardSize;
    const ed = EC.editor;
    const get = (id) => EC.state.layout.boards.find((b) => b.id === id);
    const meshes = () => { const m = []; EC.api.root.boards.traverse((o) => { if (o.isMesh && o.userData.kind === 'board') m.push(o); }); return m; };
    const out = { problems: [] };
    const n0 = EC.state.layout.boards.length;
    if (n0 !== 2) out.problems.push('initial boards ' + n0 + ' != 2');
    const id = ed.addBoard('s1', 5, 5);
    if (typeof id !== 'string' || !id) { out.problems.push('addBoard did not return an id: ' + id); return out; }
    if (EC.state.layout.boards.length !== 3) out.problems.push("addBoard('s1',5,5): boards " + EC.state.layout.boards.length + ' != 3');
    const b = get(id);
    if (!b || b.kind !== 'stand' || b.standId !== 's1' || b.w !== S.w || b.d !== S.d || b.h !== S.h) out.problems.push('added board is not a s1 stand board of CONFIG.boardSize: ' + JSON.stringify(b));
    if (meshes().length !== 3 || !meshes().some((m) => m.userData.boardId === id)) out.problems.push('root.boards meshes do not match the layout after addBoard');
    if (ed.addBoard('', 5, 5) !== null || ed.addBoard('s1', NaN, 5) !== null) out.problems.push('addBoard accepted a bad stand id or coordinate');

    if (ed.moveBoard(id, -9, 99) !== true) out.problems.push('moveBoard(-9,99) did not return true');
    const m = get(id);
    // The whole footprint stays inside: at rot 0, x >= w/2 and z <= W - d/2.
    if (!(m.x - m.w / 2 >= 0 && m.x + m.w / 2 <= H.length && m.z - m.d / 2 >= 0 && m.z + m.d / 2 <= H.width)) out.problems.push('moveBoard(-9,99) left the board footprint outside the hall: ' + JSON.stringify(m));
    if (m.x !== 0.3 || m.z !== 19.35) out.problems.push('moveBoard(-9,99) not clamped to (0.3, 19.35): ' + JSON.stringify(m));

    const main = Object.assign({}, get('main-1'));
    if (ed.moveBoard('main-1', 10, 10) !== false) out.problems.push('locked main board accepted moveBoard');
    if (ed.setBoardSize('main-1', 1, 1, 1) !== false) out.problems.push('locked main board accepted setBoardSize');
    if (ed.deleteBoard('main-1') !== false) out.problems.push('locked main board accepted deleteBoard');
    if (JSON.stringify(get('main-1')) !== JSON.stringify(main)) out.problems.push('locked main board changed');

    if (ed.setBoardSize(id, 0.8, 0.4, 1.5) !== true) out.problems.push('setBoardSize(0.8,0.4,1.5) refused');
    const sz = get(id);
    if (sz.w !== 0.8 || sz.d !== 0.4 || sz.h !== 1.5) out.problems.push('setBoardSize did not apply: ' + JSON.stringify(sz));
    const mesh = meshes().find((o) => o.userData.boardId === id);
    if (!mesh || Math.abs(mesh.geometry.parameters.height - 1.5) > 1e-9) out.problems.push('board mesh not rebuilt with the new height');
    for (const bad of [[0, 1, 1], [1, -1, 1], [1, 1, NaN], [Infinity, 1, 1]]) {
      if (ed.setBoardSize(id, bad[0], bad[1], bad[2]) !== false) out.problems.push('setBoardSize accepted ' + JSON.stringify(bad));
    }
    if (get(id).w !== 0.8) out.problems.push('rejected setBoardSize changed the board');

    if (ed.deleteBoard('no-such-board') !== false) out.problems.push('deleteBoard(unknown) did not return false');
    if (ed.deleteBoard(id) !== true || get(id) || EC.state.layout.boards.length !== 2) out.problems.push('deleteBoard did not remove the board');
    if (meshes().length !== 2) out.problems.push('board meshes ' + meshes().length + ' != 2 after deleteBoard');
    out.valid = EC.parseLayout(EC.serialize(EC.state.layout)).ok;
    if (!out.valid) out.problems.push('layout invalid after board API edits');
    return out;
  });
  problems.push(...r.problems);

  // ---- tool UI ----
  await fresh();
  await page.evaluate(() => window.EC.setMode('walk'));
  let s = await info();
  if (s.toolVisible) problems.push('"Quadretti" visible in walk mode');
  await page.click('#toolbar [data-mode="top"]');
  await page.click('#toolbar [data-mode="top"]');
  s = await info();
  if (!s.toolVisible) problems.push('"Quadretti" not visible in top view');
  if (s.boardsActive || s.panelVisible) problems.push('boards tool active before "Quadretti" was clicked');
  // Pareti -> Quadretti -> Pareti: the tools exclude each other.
  await page.click('#toolbar [data-tool="walls"]');
  await page.click('#toolbar [data-tool="boards"]');
  s = await info();
  if (!s.boardsActive || !s.panelVisible || s.wallsActive) problems.push('"Quadretti" did not take over from "Pareti": ' + JSON.stringify({ b: s.boardsActive, p: s.panelVisible, w: s.wallsActive }));
  await page.click('#toolbar [data-tool="walls"]');
  s = await info();
  if (s.boardsActive || !s.wallsActive) problems.push('"Pareti" did not take over from "Quadretti"');
  await page.click('#toolbar [data-tool="walls"]');
  await page.click('#toolbar [data-tool="boards"]');
  s = await info();
  if (!s.boardsActive || s.wallsActive) problems.push('could not switch back to "Quadretti"');

  // Snap: mirrored in the boards panel, both checkboxes follow EC.state.snapOn.
  const snapState = () => page.evaluate(() => {
    const b = document.getElementById('board-snap-toggle');
    return { board: b ? b.checked : null, walls: document.getElementById('snap-toggle').checked, on: window.EC.state.snapOn };
  });
  if (!(await page.isVisible('#board-snap-toggle'))) problems.push('no visible Snap checkbox in the boards panel');
  else {
    await page.click('#board-snap-toggle'); // off
    let sn = await snapState();
    if (sn.board !== false || sn.walls !== false || sn.on !== false) problems.push('board Snap off not mirrored: ' + JSON.stringify(sn));
    // The walls checkbox (hidden while Quadretti is on) drives the boards one too.
    await page.evaluate(() => { const el = document.getElementById('snap-toggle'); el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); });
    sn = await snapState();
    if (sn.board !== true || sn.walls !== true || sn.on !== true) problems.push('walls Snap on not mirrored in the boards panel: ' + JSON.stringify(sn));
  }

  // Main boards: locked until "Sblocca quadri principali" is ticked.
  await page.check('#unlock-main');
  if ((await page.evaluate(() => window.EC.editor.moveBoard('main-1', 10, 10))) !== true) problems.push('unlocked main board refused moveBoard');
  await page.uncheck('#unlock-main');
  if ((await page.evaluate(() => window.EC.editor.moveBoard('main-1', 12, 12))) !== false) problems.push('main board moved after re-locking');
  await fresh();

  // "Aggiungi quadretto" with nothing selected goes to stand s1.
  await page.click('#add-board');
  s = await info();
  const firstId = s.selection && s.selection.type === 'board' ? s.selection.id : null;
  const first = firstId && (await board(firstId));
  if (!first || first.standId !== 's1' || s.count !== 3) problems.push('"Aggiungi quadretto" without a selection did not add a board to s1: ' + JSON.stringify(s.selection));
  const fallbackMsg = await page.evaluate(() => document.getElementById('board-status').textContent);
  if (fallbackMsg !== 'Nessuno stand selezionato: aggiunto a s1') problems.push('no status for the s1 fallback of "Aggiungi quadretto": ' + JSON.stringify(fallbackMsg));
  // With a s1 board selected, two more go to the same stand; the list shows them.
  await page.click('#add-board');
  const stdMsg = await page.evaluate(() => document.getElementById('board-status').textContent);
  if (stdMsg !== '') problems.push('fallback status lingers after adding to a selected stand: ' + JSON.stringify(stdMsg));
  await page.click('#add-board');
  s = await info();
  const s1Boards = await page.evaluate(() => window.EC.state.layout.boards.filter((b) => b.standId === 's1').map((b) => b.id));
  if (s1Boards.length !== 3) problems.push('expected 3 boards on s1, got ' + s1Boards.length);
  if (JSON.stringify([...s.list].sort()) !== JSON.stringify([...s1Boards].sort())) problems.push('board list ' + JSON.stringify(s.list) + ' != s1 boards ' + JSON.stringify(s1Boards));
  // A board on another stand: the list follows the selected stand.
  const s3Id = await page.evaluate(() => window.EC.editor.addBoard('s3', 21, 9.8));
  await page.evaluate((id) => window.EC.editor.selectBoard(id), s3Id);
  s = await info();
  if (JSON.stringify(s.list) !== JSON.stringify([s3Id])) problems.push('board list for s3 is ' + JSON.stringify(s.list));

  // Label: distances from the board's footprint (edge). Centre z = 2.15 with
  // depth 0.3 (snap off for the placement) puts the near edge 2 m from the
  // hall edge: "Bordo: 2,00 m", computed from the footprint (z - d/2).
  await page.evaluate((id) => {
    const EC = window.EC;
    EC.state.snapOn = false;
    EC.editor.moveBoard(id, 35, 2.15);
    EC.state.snapOn = true;
    EC.editor.selectBoard(id);
  }, firstId);
  s = await info();
  const lb = await board(firstId);
  const expectEdge = (lb.z - lb.d / 2).toFixed(2).replace('.', ',');
  if (expectEdge !== '2,00') problems.push('test setup: board footprint edge not 2 m from the hall edge: ' + JSON.stringify(lb));
  if (!s.labelVisible) problems.push('distance label not visible for the selected board');
  const m = /^Parete: (\d+,\d\d) m · Bordo: (\d+,\d\d) m$/.exec(s.labelText || '');
  if (!m) problems.push('label text does not match "Parete: X,XX m · Bordo: Y,YY m": ' + JSON.stringify(s.labelText));
  else if (m[2] !== expectEdge) problems.push('hall-edge part of the label is ' + m[2] + ' m, expected ' + expectEdge + ' m (footprint)');
  // Flush against a stand wall the wall gap reads 0,00 (footprint, not centre).
  const flush = await page.evaluate((id) => {
    const EC = window.EC;
    const w = EC.state.layout.walls.find((x) => x.id === 's5-w4'); // x = 33 (left wall of s5)
    EC.editor.moveBoard(id, w.x1 - 0.3, 9.8);
    return EC.editor.boardLabelText();
  }, firstId);
  if (!/^Parete: 0,00 m · /.test(flush || '')) problems.push('board flush against a wall does not read "Parete: 0,00 m": ' + JSON.stringify(flush));
  await page.evaluate((id) => {
    const EC = window.EC;
    EC.state.snapOn = false;
    EC.editor.moveBoard(id, 35, 2.15);
    EC.state.snapOn = true;
  }, firstId);
  const anchor = await screenOf(35, 2.15, 0);
  if (!s.labelRect || Math.abs(s.labelRect.x - anchor.x) > 4 || s.labelRect.y > anchor.y + 1 || s.labelRect.y < anchor.y - 80) problems.push('label not placed just above the board: ' + JSON.stringify([s.labelRect, anchor]));
  console.log('board label: ' + s.labelText);

  // Size panel: valid input applies, invalid input is rejected.
  await page.fill('#board-w', '0.9');
  await page.dispatchEvent('#board-w', 'change');
  if ((await board(firstId)).w !== 0.9) problems.push('size panel did not set w = 0.9');
  for (const bad of ['0', '-1', 'abc', '', '1e999']) {
    // Set the raw value (a number input sanitises 'abc' to ''), then commit it.
    await page.evaluate((v) => {
      const el = document.getElementById('board-d');
      el.value = v;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, bad);
    if ((await board(firstId)).d !== 0.3) problems.push('size panel accepted d = ' + JSON.stringify(bad));
  }
  if ((await page.inputValue('#board-d')) !== '0.3') problems.push('rejected size input not reset to the board value');
  // Typing in the inputs never triggers the board shortcuts.
  await page.focus('#board-h');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('KeyR');
  const typed = await board(firstId);
  if (!typed || typed.rot !== 0) problems.push('Backspace / R typed into a size input edited the board');
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.evaluate((id) => window.EC.editor.selectBoard(id), firstId);

  // Real mouse drag of a board: moves it, shows the label, never pans the view.
  await page.mouse.move(640, 360);
  const target = await board(firstId);
  let at = await screenOf(target.x, target.z, target.h);
  await page.mouse.move(at.x, at.y);
  await page.mouse.wheel(0, -400);
  await page.mouse.wheel(0, -400);
  await page.waitForTimeout(50);
  at = await screenOf(target.x, target.z, target.h);
  s = await info();
  const centre0 = s.centre;
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 40, at.y + 20, { steps: 5 });
  await page.mouse.move(at.x + 80, at.y + 40, { steps: 5 });
  const mid = await info();
  await page.mouse.up();
  s = await info();
  const moved = await board(firstId);
  const ex = 80 / s.pxPerM;
  const ez = 40 / s.pxPerM;
  if (!mid.labelVisible || !/Bordo: \d+,\d\d m$/.test(mid.labelText || '')) problems.push('label not shown while dragging a board: ' + JSON.stringify(mid.labelText));
  if (!(Math.abs(moved.x - target.x - ex) <= 0.15 && Math.abs(moved.z - target.z - ez) <= 0.15)) problems.push('board drag moved by ' + JSON.stringify([moved.x - target.x, moved.z - target.z]) + ', expected about ' + JSON.stringify([ex, ez]));
  if (Math.abs(s.centre.x - centre0.x) > 1e-9 || Math.abs(s.centre.z - centre0.z) > 1e-9) problems.push('top view panned while dragging a board');
  if (!s.selection || s.selection.type !== 'board' || s.selection.id !== firstId) problems.push('dragged board not selected: ' + JSON.stringify(s.selection));
  console.log('board drag: ' + firstId + ' (' + target.x + ', ' + target.z + ') -> (' + moved.x + ', ' + moved.z + ')');

  // A locked main board can be selected but not dragged.
  const mainBefore = await board('main-1');
  await page.click('#toolbar [data-mode="top"]'); // reset view
  const mAt = await screenOf(mainBefore.x, mainBefore.z, mainBefore.h);
  await page.mouse.move(mAt.x, mAt.y);
  await page.mouse.down();
  await page.mouse.move(mAt.x + 60, mAt.y - 30, { steps: 6 });
  await page.mouse.up();
  const mainAfter = await board('main-1');
  s = await info();
  if (mainAfter.x !== mainBefore.x || mainAfter.z !== mainBefore.z) problems.push('locked main board was dragged');
  if (!s.selection || s.selection.id !== 'main-1') problems.push('click on a main board did not select it: ' + JSON.stringify(s.selection));

  // R rotates the selected stand board by 90 degrees, Canc deletes it.
  await page.evaluate((id) => window.EC.editor.selectBoard(id), firstId);
  await page.keyboard.press('KeyR');
  const rotated = await board(firstId);
  if (Math.abs(rotated.rot - Math.PI / 2) > 1e-9) problems.push('R rotated the board to ' + rotated.rot + ', expected pi/2');
  const nBefore = (await info()).count;
  await page.keyboard.press('Delete');
  s = await info();
  if (s.count !== nBefore - 1 || (await board(firstId))) problems.push('Delete did not remove the selected board');
  if (s.selection !== null || s.labelVisible) problems.push('selection/label not cleared after deleting the board');

  // A board dragged into another stand joins it: standId, list and stand name follow.
  await page.click('#toolbar [data-mode="top"]'); // fitted view
  const hopId = await page.evaluate(() => { const id = window.EC.editor.addBoard('s1', 7.7, 9.8); window.EC.editor.selectBoard(id); return id; });
  const hop0 = await board(hopId);
  const from = await screenOf(hop0.x, hop0.z, hop0.h);
  const to = await screenOf(14.5, 9.8, hop0.h); // centre of s2 (x 12.6..16.5)
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 5 });
  await page.mouse.move(to.x, to.y, { steps: 5 });
  const hopMid = await board(hopId);
  await page.mouse.up();
  const hop = await board(hopId);
  s = await info();
  const standLabel = await page.evaluate(() => document.getElementById('board-stand').textContent);
  if (!hop || Math.abs(hop.x - 14.5) > 0.3 || Math.abs(hop.z - 9.8) > 0.3) problems.push('test setup: board not dragged to the s2 centre: ' + JSON.stringify(hop));
  if (!hopMid || hopMid.standId !== 's1') problems.push('board changed stand before the drop: ' + JSON.stringify(hopMid));
  if (!hop || hop.standId !== 's2') problems.push('board dropped inside s2 still belongs to ' + (hop && hop.standId));
  if (JSON.stringify(s.list) !== JSON.stringify([hopId])) problems.push('board list after the drop into s2: ' + JSON.stringify(s.list));
  if (standLabel !== 'Stand s2') problems.push('selected stand after the drop: ' + JSON.stringify(standLabel));
  const savedStand = await page.evaluate((id) => window.EC.parseLayout(window.EC.serialize(window.EC.state.layout)).layout.boards.find((b) => b.id === id).standId, hopId);
  if (savedStand !== 's2') problems.push('saved JSON keeps the old stand: ' + savedStand);
  console.log('board drop: ' + hopId + ' s1 -> ' + (hop && hop.standId));

  // Leak check with several boards, in the fitted top view (everything drawn).
  await page.click('#toolbar [data-mode="top"]');
  const leak = await page.evaluate(() => {
    const EC = window.EC;
    const ids = [];
    for (let i = 0; i < 4; i++) ids.push(EC.editor.addBoard('s5', 33.8 + i * 0.8, 8.5 + (i % 2) * 2.5));
    EC.api.render();
    const m0 = { g: EC.api.renderer.info.memory.geometries, t: EC.api.renderer.info.memory.textures };
    for (let i = 0; i < 5; i++) EC.rebuild();
    EC.api.render();
    const m1 = { g: EC.api.renderer.info.memory.geometries, t: EC.api.renderer.info.memory.textures };
    let meshes = 0;
    EC.api.root.boards.traverse((o) => { if (o.isMesh && o.userData.kind === 'board') meshes++; });
    return { m0, m1, meshes, boards: EC.state.layout.boards.length, ok: ids.every((x) => typeof x === 'string') };
  });
  if (!leak.ok) problems.push('addBoard on s5 failed');
  if (leak.m0.g !== leak.m1.g || leak.m0.t !== leak.m1.t) problems.push('rebuild with boards leaks GPU memory: ' + JSON.stringify([leak.m0, leak.m1]));
  if (leak.meshes !== leak.boards) problems.push('board meshes ' + leak.meshes + ' != boards ' + leak.boards);
  console.log('boards: ' + leak.boards + ' boards, memory ' + JSON.stringify(leak.m1) + ' stable over 5 rebuilds');

  // Screenshot: zoom on stand s5 with its boards, one selected with its label.
  const sel = await page.evaluate(() => {
    const EC = window.EC;
    const id = EC.state.layout.boards.filter((b) => b.standId === 's5')[1].id;
    EC.editor.selectBoard(id);
    return EC.state.layout.boards.find((b) => b.id === id);
  });
  await page.evaluate(() => window.EC.editor.rotateBoard(window.EC.state.selection.id));
  const sAt = await screenOf(sel.x, sel.z, 0);
  await page.mouse.move(sAt.x, sAt.y);
  for (let i = 0; i < 2; i++) await page.mouse.wheel(0, -400);
  await page.waitForTimeout(50);
  s = await info();
  if (!s.labelVisible) problems.push('label hidden for the selected board in the screenshot view');
  await page.screenshot({ path: boardsPath });
  console.log('boards (stand s5 with boards and label): ' + boardsPath);

  // Walk mode hides the tool, the panel and the label.
  await page.evaluate(() => window.EC.setMode('walk'));
  s = await info();
  if (s.toolVisible || s.panelVisible || s.labelVisible) problems.push('boards tool/panel/label visible in walk mode');
  const nw = s.count;
  await page.keyboard.press('Delete');
  if ((await info()).count !== nw) problems.push('Delete removed a board in walk mode');
  await page.evaluate(() => window.EC.setMode('top'));
  // Deselecting hides the label.
  await page.evaluate(() => window.EC.editor.selectBoard(null));
  if ((await info()).labelVisible) problems.push('label still visible with no selection');

  const v = await page.evaluate(() => window.EC.parseLayout(window.EC.serialize(window.EC.state.layout)).ok);
  if (!v) problems.push('layout invalid after board editing');
  for (const p of problems) fail(p);
}

// ---- warnings, save/load (Task 9) --------------------------------------------
// Snapshot of what a load must leave untouched (layout reference, wall meshes)
// plus the status line and warnings panel as plain text.
const uiState = (page) => page.evaluate(() => {
  const EC = window.EC;
  let meshes = 0;
  EC.api.root.stands.traverse((o) => { if (o.isMesh && o.userData.kind === 'standWall') meshes++; });
  const st = document.getElementById('status');
  const items = Array.from(document.querySelectorAll('#warnings-list li'));
  const overlay = EC.api.scene.getObjectByName('warningsOverlay');
  return {
    same: EC.state.layout === window.__before,
    walls: EC.state.layout.walls.length,
    boards: EC.state.layout.boards.length,
    meshes,
    selection: EC.state.selection,
    status: st ? st.textContent : null,
    statusError: st ? st.classList.contains('error') : null,
    statusChildren: st ? st.children.length : null,
    warnings: items.map((li) => li.textContent),
    warningChildren: items.reduce((n, li) => n + li.querySelectorAll('img,script').length, 0),
    markers: overlay ? overlay.children.length : -1,
    overlayInStands: !!overlay && overlay.parent === EC.api.root.stands
  };
});

// Runs fn while answering every dialog (accept or dismiss); returns the
// dialogs seen as 'type: message'. The handler is removed afterwards, so a
// dialog that never fires cannot leak into a later step.
async function withDialog(page, accept, fn) {
  const seen = [];
  const handler = (d) => { seen.push(d.type() + ': ' + d.message()); (accept ? d.accept() : d.dismiss()).catch(() => {}); };
  page.on('dialog', handler);
  try { await fn(); } finally { page.off('dialog', handler); }
  return seen;
}

async function checkWarningsAndFiles(page) {
  const problems = [];
  const have = await page.evaluate(() => ({
    refresh: typeof window.EC.refreshWarnings === 'function',
    files: !!window.EC.files && ['save', 'load', 'loadFromFile', 'download', 'reset', 'loadText'].every((k) => typeof window.EC.files[k] === 'function'),
    ui: ['#warnings-list', '#status', '#save-layout', '#load-layout', '#load-file-button', '#download-layout', '#reset-layout', '#load-file', '#snap-toggle']
      .filter((s) => !document.querySelector(s))
  }));
  if (!have.refresh) fail('EC.refreshWarnings is not a function');
  if (!have.files) fail('EC.files API missing (save, load, loadFromFile, download, reset, loadText)');
  if (have.ui.length) fail('missing UI elements: ' + have.ui.join(', '));
  if (!have.refresh || !have.files || have.ui.length) return;

  const fresh = () => page.evaluate(() => {
    const EC = window.EC;
    EC.state.layout = EC.initialLayout();
    EC.state.selection = null;
    EC.rebuild();
    EC.refreshWarnings();
  });
  const mark = () => page.evaluate(() => { window.__before = window.EC.state.layout; });

  // ---- warnings: blocked exit, then a narrow passage ----
  await page.evaluate(() => window.EC.setMode('top'));
  await fresh();
  let s = await uiState(page);
  if (s.warnings.length !== 1 || !/Nessun avviso/.test(s.warnings[0])) problems.push('initial layout should list "Nessun avviso": ' + JSON.stringify(s.warnings));
  if (s.markers !== 0) problems.push('initial layout has ' + s.markers + ' warning markers');
  // s1-w1 runs (5.8, 6.7)-(9.7, 6.7): moved by (-3, -6.7) it lies on z = 0 from
  // x = 2.8 to 6.7, across exit-left-1 (x 2.5..5.5).
  const moved = await page.evaluate(() => window.EC.editor.moveWall('s1-w1', -3, -6.7));
  const w = await page.evaluate(() => window.EC.state.layout.walls.find((x) => x.id === 's1-w1'));
  if (!moved || w.z1 !== 0 || w.z2 !== 0 || !(w.x1 < 5.5 && w.x2 > 2.5)) problems.push('test setup: s1-w1 not moved across exit-left-1: ' + JSON.stringify(w));
  let list = await page.evaluate(() => window.EC.clearanceWarnings(window.EC.state.layout.walls, window.EC.CONFIG.exits, window.EC.CONFIG.minGap));
  if (list.filter((x) => x.kind === 'exit').length !== 1 || list.length !== 1) problems.push('expected exactly one exit warning: ' + JSON.stringify(list));
  s = await uiState(page);
  if (s.warnings.length !== 1 || s.warnings[0] !== 'Uscita bloccata: uscita sinistra in alto') problems.push('panel after blocking exit-left-1: ' + JSON.stringify(s.warnings));
  if (s.markers < 1) problems.push('no warning marker drawn for the blocked exit');
  const exitTitle = await page.evaluate(() => document.querySelector('#warnings-list li').title);
  if (exitTitle !== 'exit-left-1') problems.push('exit warning title attribute: ' + JSON.stringify(exitTitle));
  // A wall in front of an exit (parallel, 0.3 m inside) blocks it too.
  const front = await page.evaluate(() => {
    const EC = window.EC;
    const walls = [{ id: 'f', standId: 'f', x1: 2.5, z1: 0.3, x2: 5.5, z2: 0.3 }];
    return EC.displayWarnings(walls, EC.CONFIG.exits, EC.CONFIG.minGap).map((x) => EC.warningText(x, EC.CONFIG.minGap));
  });
  if (JSON.stringify(front) !== JSON.stringify(['Uscita bloccata: uscita sinistra in alto'])) problems.push('wall in front of exit-left-1 not reported: ' + JSON.stringify(front));
  if (s.overlayInStands) problems.push('warnings overlay lives inside root.stands');

  // Narrow passage: s2-w4 (x = 12.6) moved 2.5 m towards s1 (x = 9.7) -> 0.40 m.
  // Several wall pairs of s1/s2 are closer than 1.2 m; the panel shows one line.
  const moved2 = await page.evaluate(() => window.EC.editor.moveWall('s2-w4', -2.5, 0));
  if (!moved2) problems.push('a wall edit was blocked while a warning was showing');
  list = await page.evaluate(() => window.EC.clearanceWarnings(window.EC.state.layout.walls, window.EC.CONFIG.exits, window.EC.CONFIG.minGap));
  const gaps = list.filter((x) => x.kind === 'gap');
  if (gaps.length < 2) problems.push('test setup: expected several wall-pair gap warnings, got ' + gaps.length);
  s = await uiState(page);
  const gapLines = s.warnings.filter((t) => t.startsWith('Passaggio < 1,2 m'));
  if (gapLines.length !== 1 || gapLines[0] !== 'Passaggio < 1,2 m: 0,40 m tra s1 e s2') problems.push('gap warnings not deduped per stand pair: ' + JSON.stringify(s.warnings));
  if (s.warnings.length !== 2) problems.push('expected 2 panel lines (exit + gap): ' + JSON.stringify(s.warnings));
  if (s.markers < 2) problems.push('expected a marker per listed warning, got ' + s.markers);

  // Markers are disposed on refresh: GPU memory stable over refreshes. Only
  // drawn geometry is counted, so use the fitted top view (markers in frame).
  await page.click('#toolbar [data-mode="top"]');
  const mem = await page.evaluate(() => {
    const EC = window.EC;
    EC.api.render();
    const m0 = { g: EC.api.renderer.info.memory.geometries, t: EC.api.renderer.info.memory.textures };
    for (let i = 0; i < 5; i++) { EC.refreshWarnings(); EC.api.render(); }
    const m1 = { g: EC.api.renderer.info.memory.geometries, t: EC.api.renderer.info.memory.textures };
    return { m0, m1 };
  });
  if (mem.m0.g !== mem.m1.g || mem.m0.t !== mem.m1.t) problems.push('refreshWarnings leaks GPU memory: ' + JSON.stringify(mem));
  // Board edits refresh (and autosave) too.
  const bId = await page.evaluate(() => window.EC.editor.addBoard('s5', 34, 9));
  if (!bId) problems.push('addBoard failed with warnings showing');

  // ---- failed loads never half-apply; errors are plain text ----
  const good = await page.evaluate(() => window.EC.serialize(window.EC.state.layout));
  const g = JSON.parse(good);
  const badCases = [
    ['{bad', '{bad'],
    ['empty', ''],
    ['version 2', JSON.stringify(Object.assign({}, g, { version: 2 }))],
    ['bad board', JSON.stringify(Object.assign({}, g, { boards: g.boards.concat([{ id: 'x', standId: 's1', kind: 'stand', x: 1, z: 1, rot: 0, w: 0, d: 0.3, h: 1.2 }]) }))],
    ['html id', JSON.stringify(Object.assign({}, g, { walls: g.walls.concat([Object.assign({}, g.walls[0]), Object.assign({}, g.walls[0])]).map((x, i, a) => (i >= a.length - 2 ? Object.assign({}, x, { id: '<img src=x onerror=window.__xss=1>' }) : x)) }))]
  ];
  for (const [name, text] of badCases) {
    await mark();
    const s0 = await uiState(page);
    const res = await page.evaluate((t) => { try { return window.EC.files.loadText(t); } catch (e) { return 'threw: ' + e.message; } }, text);
    s = await uiState(page);
    if (res !== false) problems.push('loadText(' + name + ') returned ' + JSON.stringify(res));
    if (!s.same || s.meshes !== s0.meshes || s.walls !== s0.walls) problems.push('loadText(' + name + ') changed the layout');
    if (!s.statusError || !/^Caricamento non riuscito: ./.test(s.status)) problems.push('loadText(' + name + ') did not show an error: ' + JSON.stringify(s.status));
    if (s.statusChildren !== 0) problems.push('status line has child elements after ' + name + ' (innerHTML?)');
    if (JSON.stringify(s.warnings) !== JSON.stringify(s0.warnings)) problems.push('warnings changed after a failed load (' + name + ')');
  }
  s = await uiState(page);
  if (!s.status.includes('<img src=x')) problems.push('html in an error was not shown as literal text: ' + s.status);
  if (await page.evaluate(() => window.__xss)) problems.push('html in an error was executed');

  // Bad file through the hidden file input.
  await mark();
  await page.evaluate(() => { document.getElementById('status').textContent = ''; });
  await page.setInputFiles('#load-file', { name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{bad') });
  await page.waitForFunction(() => /non riuscito/.test(document.getElementById('status').textContent), null, { timeout: 5000 }).catch(() => {});
  s = await uiState(page);
  if (!s.same || !s.statusError || !/JSON/.test(s.status)) problems.push('bad file: layout changed or no error: ' + JSON.stringify(s.status));

  // Good file: replaces the layout, clears the selection, refreshes warnings.
  const four = JSON.stringify({ version: 1, walls: [
    { id: 'a1', standId: 'a', x1: 3, z1: 0, x2: 6, z2: 0 }, { id: 'a2', standId: 'a', x1: 6, z1: 0, x2: 6, z2: 3 },
    { id: 'b1', standId: 'b', x1: 6.5, z1: 0.5, x2: 6.5, z2: 3 }, { id: 'b2', standId: 'b', x1: 6.5, z1: 3, x2: 9, z2: 3 }
  ], boards: [] });
  await page.evaluate(() => window.EC.editor.selectBoard(window.EC.state.layout.boards[0].id));
  // Carica asks before replacing the current work: cancelling changes nothing.
  await mark();
  let asked = await withDialog(page, false, async () => {
    await page.setInputFiles('#load-file', { name: 'ok.json', mimeType: 'application/json', buffer: Buffer.from(four) });
    await page.waitForFunction(() => /annullat/i.test(document.getElementById('status').textContent), null, { timeout: 3000 }).catch(() => {});
  });
  s = await uiState(page);
  if (asked.length !== 1 || !/^confirm: /.test(asked[0])) problems.push('loading a file did not ask for confirmation once: ' + JSON.stringify(asked));
  if (!s.same || s.walls === 4) problems.push('cancelled file load changed the layout');
  if (s.statusError || !/annullat/i.test(s.status)) problems.push('cancelled file load: status ' + JSON.stringify(s.status));
  await withDialog(page, true, async () => {
    await page.setInputFiles('#load-file', { name: 'ok.json', mimeType: 'application/json', buffer: Buffer.from(four) });
    await page.waitForFunction(() => window.EC.state.layout.walls.length === 4, null, { timeout: 5000 }).catch(() => {});
  });
  s = await uiState(page);
  if (s.walls !== 4 || s.meshes !== 4 || s.boards !== 0) problems.push('good file not applied: ' + JSON.stringify(s));
  if (s.selection !== null) problems.push('selection not cleared after a load');
  if (s.statusError || !/caricata/i.test(s.status)) problems.push('good file: status ' + JSON.stringify(s.status));
  if (JSON.stringify(s.warnings) !== JSON.stringify(['Uscita bloccata: uscita sinistra in alto', 'Passaggio < 1,2 m: 0,50 m tra a e b'])) problems.push('warnings not refreshed after a load: ' + JSON.stringify(s.warnings));

  // ---- Salva / Carica ----
  await page.click('#save-layout');
  s = await uiState(page);
  const stored = await page.evaluate(() => localStorage.getItem(window.EC.STORAGE_KEY));
  if (!stored || JSON.parse(stored).walls.length !== 4) problems.push('Salva did not store the layout');
  if (s.statusError || !/salvata/i.test(s.status)) problems.push('Salva status: ' + JSON.stringify(s.status));
  // The next edit clears the message, so "salvata" never lingers after later changes.
  await page.evaluate(() => window.EC.editor.moveWall('b2', 0, 0.5));
  s = await uiState(page);
  if (s.status !== '' || s.statusError) problems.push('status not cleared by the next edit after Salva: ' + JSON.stringify(s.status));
  await fresh();
  await mark();
  asked = await withDialog(page, false, () => page.click('#load-layout'));
  s = await uiState(page);
  if (asked.length !== 1 || !/^confirm: /.test(asked[0])) problems.push('Carica did not ask for confirmation once before replacing the layout: ' + JSON.stringify(asked));
  if (!s.same || s.walls !== 36) problems.push('Carica changed the layout although the confirm was dismissed');
  if (s.statusError || !/annullat/i.test(s.status)) problems.push('cancelled Carica: status ' + JSON.stringify(s.status));
  await withDialog(page, true, () => page.click('#load-layout'));
  s = await uiState(page);
  if (s.walls !== 4 || s.meshes !== 4) problems.push('Carica did not restore the saved layout: ' + s.walls);
  if (s.statusError || !/caricata/i.test(s.status)) problems.push('Carica status: ' + JSON.stringify(s.status));
  await fresh();
  if ((await page.evaluate(() => window.EC.files.load(true))) !== true || (await uiState(page)).walls !== 4) problems.push('EC.files.load(true) did not bypass the confirm');
  // A corrupt saved slot: error, layout untouched, no file picker needed.
  await page.evaluate(() => localStorage.setItem(window.EC.STORAGE_KEY, '{"version":1,"walls":"nope","boards":[]}'));
  await mark();
  await page.click('#load-layout');
  s = await uiState(page);
  if (!s.same || !s.statusError || !/walls/.test(s.status)) problems.push('corrupt saved slot: ' + JSON.stringify(s));
  // Nothing saved: Carica opens the file picker.
  await page.evaluate(() => localStorage.removeItem(window.EC.STORAGE_KEY));
  const chooser = page.waitForEvent('filechooser', { timeout: 3000 }).then(() => true, () => false);
  await page.click('#load-layout');
  if (!(await chooser)) problems.push('Carica with nothing saved did not open the file picker');
  const chooser2 = page.waitForEvent('filechooser', { timeout: 3000 }).then(() => true, () => false);
  await page.click('#load-file-button');
  if (!(await chooser2)) problems.push('"Carica da file" did not open the file picker');

  // "Scarica file" always offers the JSON.
  const dl = page.waitForEvent('download', { timeout: 5000 });
  await page.click('#download-layout');
  try {
    const d = await dl;
    if (d.suggestedFilename() !== 'espocentro-layout.json') problems.push('download name ' + d.suggestedFilename());
    const p = await d.path();
    const ok = await page.evaluate((t) => window.EC.parseLayout(t).ok, fs.readFileSync(p, 'utf8'));
    if (!ok) problems.push('downloaded layout does not parse');
  } catch (e) { problems.push('"Scarica file" did not download: ' + e.message); }

  // ---- Ripristina pianta: dismissing the confirm keeps the layout ----
  await mark();
  page.once('dialog', (d) => d.dismiss());
  await page.click('#reset-layout');
  s = await uiState(page);
  if (!s.same) problems.push('Ripristina changed the layout although the confirm was dismissed');
  page.once('dialog', (d) => d.accept());
  await page.click('#reset-layout');
  s = await uiState(page);
  if (s.walls !== 36 || s.meshes !== 36 || s.warnings.length !== 1 || !/Nessun avviso/.test(s.warnings[0])) problems.push('Ripristina did not restore the initial layout: ' + JSON.stringify(s));
  if (s.statusError || !/ripristinata/i.test(s.status)) problems.push('Ripristina status: ' + JSON.stringify(s.status));
  if ((await page.evaluate(() => window.EC.files.reset(true))) !== true) problems.push('EC.files.reset(true) did not bypass the confirm');

  // ---- autosave: silent, debounced ----
  await page.evaluate(() => window.EC.editor.moveWall('s3-w1', 0, -1));
  await page.waitForTimeout(800);
  const auto = await page.evaluate(() => {
    const t = localStorage.getItem(window.EC.files.AUTOSAVE_KEY);
    const w = t && JSON.parse(t).walls.find((x) => x.id === 's3-w1');
    return w ? w.z1 : null;
  });
  if (auto !== 5.7) problems.push('autosave did not store the edit: s3-w1 z1 = ' + auto);

  for (const p of problems) fail(p);
}

// Fresh contexts: autosave restore, corrupt autosave, throwing localStorage.
async function checkStorageContexts(browser) {
  const problems = [];
  async function open(init, tag) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, acceptDownloads: true });
    const errors = [];
    if (init) await context.addInitScript(init);
    const page = await context.newPage();
    page.on('console', (m) => { if (m.type() === 'error') errors.push(tag + ' console: ' + m.text()); });
    page.on('pageerror', (e) => errors.push(tag + ' pageerror: ' + e.message));
    await page.goto(pathToFileURL(indexPath).href);
    await page.waitForFunction(() => window.EC && window.EC.ready === true, null, { timeout: 15000 });
    return { context, page, errors };
  }

  // Autosave restore across a reload; nothing shown on the silent path.
  {
    const { context, page, errors } = await open(null, 'autosave');
    await page.evaluate(() => window.EC.editor.moveWall('s4-w1', 0, -2));
    await page.waitForTimeout(800);
    const page2 = await context.newPage();
    page2.on('pageerror', (e) => errors.push('autosave reload pageerror: ' + e.message));
    await page2.goto(pathToFileURL(indexPath).href);
    await page2.waitForFunction(() => window.EC && window.EC.ready === true, null, { timeout: 15000 });
    const r = await page2.evaluate(() => ({
      z: window.EC.state.layout.walls.find((w) => w.id === 's4-w1').z1,
      status: document.getElementById('status').textContent
    }));
    if (r.z !== 4.7) problems.push('autosaved layout not restored on boot: s4-w1 z1 = ' + r.z);
    if (r.status !== '') problems.push('boot shows a status message: ' + JSON.stringify(r.status));
    problems.push(...errors);
    await context.close();
  }

  // Corrupt autosave: boot on the initial layout, silently.
  {
    const { context, page, errors } = await open(() => {
      try { localStorage.setItem('espocentro-padiglione-a-v1-autosave', '{bad'); } catch (e) { /* ignore */ }
    }, 'corrupt autosave');
    const r = await page.evaluate(() => ({ walls: window.EC.state.layout.walls.length, status: document.getElementById('status').textContent }));
    if (r.walls !== 36 || r.status !== '') problems.push('corrupt autosave: ' + JSON.stringify(r));
    problems.push(...errors);
    await context.close();
  }

  // Throwing localStorage: a getter that throws, and methods that throw.
  const stubs = {
    'throwing getter': () => {
      Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('denied', 'SecurityError'); } });
    },
    'throwing methods': () => {
      for (const k of ['getItem', 'setItem', 'removeItem', 'clear', 'key']) {
        Storage.prototype[k] = function () { throw new DOMException('quota', 'QuotaExceededError'); };
      }
    }
  };
  for (const [tag, init] of Object.entries(stubs)) {
    const { context, page, errors } = await open(init, tag);
    const boot = await page.evaluate(() => window.EC.state.layout.walls.length);
    if (boot !== 36) problems.push(tag + ': boot layout has ' + boot + ' walls');
    await page.evaluate(() => window.EC.editor.moveWall('s1-w1', 0, -1)); // schedules a (failing) autosave
    const dl = page.waitForEvent('download', { timeout: 5000 });
    const threw = await page.evaluate(() => { try { window.EC.files.save(); return null; } catch (e) { return e.message; } });
    if (threw) problems.push(tag + ': Salva threw ' + threw);
    try {
      const d = await dl;
      if (d.suggestedFilename() !== 'espocentro-layout.json') problems.push(tag + ': download name ' + d.suggestedFilename());
      const text = fs.readFileSync(await d.path(), 'utf8');
      const ok = await page.evaluate((t) => { const r = window.EC.parseLayout(t); return r.ok && r.layout.walls.find((w) => w.id === 's1-w1').z1 === 5.7; }, text);
      if (!ok) problems.push(tag + ': downloaded file is not the current layout');
    } catch (e) {
      problems.push(tag + ': Salva did not trigger a download: ' + e.message);
    }
    const status = await page.evaluate(() => document.getElementById('status').textContent);
    if (!/espocentro-layout\.json/.test(status)) problems.push(tag + ': status does not mention the download: ' + JSON.stringify(status));
    // Carica falls back to the file picker; the button click must not throw.
    const chooser = page.waitForEvent('filechooser', { timeout: 3000 }).then(() => true, () => false);
    await page.click('#load-layout');
    if (!(await chooser)) problems.push(tag + ': Carica did not open the file picker');
    await page.waitForTimeout(700); // let the debounced autosave run (and fail silently)
    problems.push(...errors);
    console.log('storage (' + tag + '): boot ok, Salva downloaded espocentro-layout.json');
    await context.close();
  }
  for (const p of problems) fail(p);
}

// ---- joints on a phone-sized view (review fix 2026-11-30) --------------------
// At fit zoom on a 390 px wide screen a 3.9 m stand wall is about 20 px long:
// the joint nodes must not cover it, and a tap must never be a dead input.
async function checkPhoneJoints(browser) {
  const problems = [];
  const context = await browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 1 });
  const errors = [];
  const page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push('phone console: ' + m.text()); });
  page.on('pageerror', (e) => errors.push('phone pageerror: ' + e.message));
  await page.goto(pathToFileURL(indexPath).href);
  await page.waitForFunction(() => window.EC && window.EC.ready === true, null, { timeout: 15000 });
  await page.evaluate(() => {
    const EC = window.EC;
    EC.state.layout = EC.initialLayout();
    EC.state.selection = null;
    EC.rebuild();
    EC.setMode('top');
  });
  if (!(await page.evaluate(() => window.EC.editor.isActive()))) await page.click('#toolbar [data-tool="walls"]');
  const screenOf = (x, z) => page.evaluate(([px, pz]) => {
    const EC = window.EC;
    const v = new THREE.Vector3(px, EC.CONFIG.wallHeight, pz).project(EC.getActiveCamera());
    const r = document.getElementById('view').getBoundingClientRect();
    return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
  }, [x, z]);
  const onCanvas = (p) => page.evaluate(([x, y]) => document.elementFromPoint(x, y) === document.getElementById('view'), [p.x, p.y]);
  const ppm = await page.evaluate(() => { const t = window.EC.nav.topCamera; return document.getElementById('view').clientWidth * t.zoom / (t.right - t.left); });
  const wallPx = 3.9 * ppm;
  if (!(wallPx < 30)) problems.push('phone view is not phone-like: a 3.9 m wall is ' + wallPx.toFixed(1) + ' px');
  const sel = () => page.evaluate(() => window.EC.state.selection);
  const get = (id) => page.evaluate((wid) => Object.assign({}, window.EC.state.layout.walls.find((w) => w.id === wid)), id);

  // s5 (x 33..36.9, z 6.7..12.8): click the middle of its top wall s5-w1.
  const mid = await screenOf(34.95, 6.7);
  if (!(await onCanvas(mid))) problems.push('phone: the middle of s5-w1 is covered by a panel at ' + JSON.stringify(mid));
  const w0 = await get('s5-w1');
  await page.mouse.click(mid.x, mid.y);
  let s = await sel();
  if (!s || s.id !== 's5-w1') problems.push('phone: a click on the middle of s5-w1 selected ' + JSON.stringify(s));
  if (JSON.stringify(await get('s5-w1')) !== JSON.stringify(w0)) problems.push('phone: a click on the middle of s5-w1 moved it');

  // Click exactly on a joint node (s6 corner 1, x 39.8, z 6.7): a wall gets selected.
  await page.evaluate(() => window.EC.editor.select(null));
  const node = await page.evaluate(() => window.EC.editor.jointScreenPositions().find((j) => j.id === 'j-s6-1'));
  if (!node) problems.push('phone: no screen position for joint j-s6-1');
  else {
    if (!(await onCanvas(node))) problems.push('phone: joint j-s6-1 is covered by a panel');
    const before = JSON.stringify(await page.evaluate(() => window.EC.state.layout.walls));
    await page.mouse.click(node.x, node.y);
    s = await sel();
    if (!s || !['s6-w1', 's6-w4'].includes(s.id)) problems.push('phone: a click on joint j-s6-1 selected ' + JSON.stringify(s) + ' (expected s6-w1 or s6-w4)');
    if (JSON.stringify(await page.evaluate(() => window.EC.state.layout.walls)) !== before) problems.push('phone: a click on a joint changed the layout');
    if (!(node.hit >= 6 && node.hit < 15)) problems.push('phone: joint hit radius ' + node.hit + ' px is not capped (6..15)');
  }

  // Dragging a joint node still moves the whole joint.
  await page.evaluate(() => window.EC.editor.select(null));
  const j7 = await page.evaluate(() => window.EC.editor.jointScreenPositions().find((j) => j.id === 'j-s7-1'));
  if (!j7) problems.push('phone: no screen position for joint j-s7-1');
  else {
    const a0 = await get('s7-w1');
    await page.mouse.move(j7.x, j7.y);
    await page.mouse.down();
    await page.mouse.move(j7.x - 5, j7.y - 4, { steps: 3 });
    await page.mouse.move(j7.x - 10, j7.y - 8, { steps: 3 });
    await page.mouse.up();
    const a = await get('s7-w1');
    const b = await get('s7-w4');
    const moved = Math.hypot(a.x1 - a0.x1, a.z1 - a0.z1);
    if (!(moved > 1) || a.x1 !== b.x2 || a.z1 !== b.z2) problems.push('phone: dragging joint j-s7-1 did not move it: ' + JSON.stringify({ a0, a, b }));
    console.log('phone joints: ' + ppm.toFixed(2) + ' px/m, 3.9 m wall = ' + wallPx.toFixed(1) + ' px, joint hit ' + (node && node.hit) + ' px; mid click -> ' + JSON.stringify(s) + ', drag moved the joint ' + moved.toFixed(2) + ' m');
  }
  problems.push(...errors);
  await context.close();
  for (const p of problems) fail(p);
}

// ---- selection handles on a phone and on a desktop (final fix 2026-11-30) ----
// With a wall SELECTED at phone fit zoom (a 3.9 m wall is about 20 px), its
// end handles must not cover the whole wall: a drag from the middle moves it
// (same delta at both ends, same length); a tap on its own corner keeps a
// wall of that corner selected and changes nothing; at 1280x720 an endpoint
// handle keeps its 14 px reach and still stretches the wall.
async function checkPhoneHandles(browser) {
  const problems = [];
  const errors = [];
  const open = async (width, height) => {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.on('console', (m) => { if (m.type() === 'error') errors.push('handles ' + width + ' console: ' + m.text()); });
    page.on('pageerror', (e) => errors.push('handles ' + width + ' pageerror: ' + e.message));
    await page.goto(pathToFileURL(indexPath).href);
    await page.waitForFunction(() => window.EC && window.EC.ready === true, null, { timeout: 15000 });
    await page.evaluate(() => { window.EC.files.reset(true); window.EC.setMode('top'); });
    if (!(await page.evaluate(() => window.EC.editor.isActive()))) await page.click('#toolbar [data-tool="walls"]');
    return { context, page };
  };
  const helpers = (page) => ({
    screenOf: (x, z) => page.evaluate(([px, pz]) => {
      const EC = window.EC;
      const v = new THREE.Vector3(px, EC.CONFIG.wallHeight, pz).project(EC.getActiveCamera());
      const r = document.getElementById('view').getBoundingClientRect();
      return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
    }, [x, z]),
    get: (id) => page.evaluate((wid) => Object.assign({}, window.EC.state.layout.walls.find((w) => w.id === wid)), id),
    sel: () => page.evaluate(() => window.EC.state.selection),
    ppm: () => page.evaluate(() => { const t = window.EC.nav.topCamera; return document.getElementById('view').clientWidth * t.zoom / (t.right - t.left); }),
    drag: async (from, dx, dy) => {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 3 });
      await page.mouse.move(from.x + dx, from.y + dy, { steps: 3 });
      await page.mouse.up();
    }
  });
  const len = (w) => Math.hypot(w.x2 - w.x1, w.z2 - w.z1);

  // ---- phone 390x800 ----
  {
    const { context, page } = await open(390, 800);
    const h = helpers(page);
    const ppm = await h.ppm();
    // s5-w1: x 33..36.9 at z 6.7, top wall of s5. Select it by clicking its middle.
    const mid = await h.screenOf(34.95, 6.7);
    await page.mouse.click(mid.x, mid.y);
    let s = await h.sel();
    if (!s || s.id !== 's5-w1') problems.push('phone handles: a click on the middle of s5-w1 selected ' + JSON.stringify(s));
    const hit = await page.evaluate((p) => window.EC.editorCore.handleSizePx ? window.EC.editorCore.handleSizePx(3.9 * p).hit : null, ppm);
    // With s5-w1 still selected: drag its middle up (towards z = 0) by 12 px.
    const w0 = await h.get('s5-w1');
    await h.drag(mid, 0, -12);
    const w1 = await h.get('s5-w1');
    const d1 = { x: w1.x1 - w0.x1, z: w1.z1 - w0.z1 };
    const d2 = { x: w1.x2 - w0.x2, z: w1.z2 - w0.z2 };
    const moved = Math.abs(d1.x - d2.x) < 1e-6 && Math.abs(d1.z - d2.z) < 1e-6 && Math.abs(len(w1) - len(w0)) < 1e-6 && Math.hypot(d1.x, d1.z) > 0.5;
    if (!moved) problems.push('phone handles: a drag from the middle of the selected s5-w1 did not move it (stretched?): ' + JSON.stringify({ w0, w1 }));
    s = await h.sel();
    if (!s || s.id !== 's5-w1') problems.push('phone handles: the body drag lost the selection: ' + JSON.stringify(s));
    // Tap the selected wall's own corner (s5 corner 1, joint j-s5-1).
    const corner = { x: w1.x1, z: w1.z1 };
    const cp = await h.screenOf(corner.x, corner.z);
    const before = JSON.stringify(await page.evaluate(() => window.EC.state.layout.walls));
    await page.mouse.click(cp.x, cp.y);
    s = await h.sel();
    const atCorner = await page.evaluate(([id, x, z]) => {
      const w = window.EC.state.layout.walls.find((k) => k.id === id);
      return !!w && ((Math.abs(w.x1 - x) < 1e-6 && Math.abs(w.z1 - z) < 1e-6) || (Math.abs(w.x2 - x) < 1e-6 && Math.abs(w.z2 - z) < 1e-6));
    }, [s && s.id, corner.x, corner.z]);
    if (!s || s.type !== 'wall' || !atCorner) problems.push('phone handles: a tap on the selected wall\'s corner selected ' + JSON.stringify(s));
    if (JSON.stringify(await page.evaluate(() => window.EC.state.layout.walls)) !== before) problems.push('phone handles: a tap on the corner changed the layout');
    const handles = await page.evaluate(() => window.EC.editor.handleScreenPositions());
    if (!handles) problems.push('phone handles: no handles after the corner tap');
    // A tap on the rotate handle (off the wall, 34 px into the stand) keeps the selection.
    await page.evaluate(() => window.EC.editor.select('s5-w1'));
    const rh = await page.evaluate(() => window.EC.editor.handleScreenPositions());
    const beforeRot = JSON.stringify(await page.evaluate(() => window.EC.state.layout.walls));
    if (rh) await page.mouse.click(rh.rotate.x, rh.rotate.y);
    const sr = await h.sel();
    if (!sr || sr.id !== 's5-w1') problems.push('phone handles: a tap on the rotate handle selected ' + JSON.stringify(sr));
    if (JSON.stringify(await page.evaluate(() => window.EC.state.layout.walls)) !== beforeRot) problems.push('phone handles: a tap on the rotate handle changed the layout');
    console.log('phone handles: ' + ppm.toFixed(2) + ' px/m, end handle hit ' + hit + ' px; body drag moved s5-w1 by ' +
      JSON.stringify(d1) + ', corner tap -> ' + JSON.stringify(s));
    if (!(hit >= 6 && hit < 14)) problems.push('phone handles: end handle hit radius ' + hit + ' px is not capped');
    await context.close();
  }

  // ---- desktop 1280x720: the endpoint handle keeps its reach ----
  {
    const { context, page } = await open(1280, 720);
    const h = helpers(page);
    await page.evaluate(() => window.EC.editor.select('s5-w2'));
    const w0 = await h.get('s5-w2'); // x 36.9, z 6.7 .. 12.8 (right wall of s5)
    const ppm = await h.ppm();
    const hit = await page.evaluate((p) => window.EC.editorCore.handleSizePx ? window.EC.editorCore.handleSizePx(window.EC.editorCore.shortestWallAt(window.EC.state.layout, 36.9, 12.8) * p).hit : null, ppm);
    if (hit !== 14) problems.push('desktop handles: end handle hit radius ' + hit + ' px, expected 14');
    // Grab endpoint 2 12 px off its centre (inside 14 px) and pull it down 40 px.
    await page.evaluate(() => window.EC.editor.unlinkWall('s5-w2')); // stretch alone, no joint drag
    const hp = await page.evaluate(() => window.EC.editor.handleScreenPositions());
    await h.drag({ x: hp.e2.x + 8, y: hp.e2.y + 9 }, 0, 40);
    const w1 = await h.get('s5-w2');
    if (!(w1.z2 > w0.z2 + 0.5) || w1.x1 !== w0.x1 || w1.z1 !== w0.z1) problems.push('desktop handles: an endpoint handle drag did not stretch s5-w2: ' + JSON.stringify({ w0, w1 }));
    console.log('desktop handles: ' + ppm.toFixed(2) + ' px/m, end handle hit ' + hit + ' px; e2 drag z2 ' + w0.z2 + ' -> ' + w1.z2);
    await context.close();
  }
  problems.push(...errors);
  for (const p of problems) fail(p);
}

// ---- "Cavi" on a phone: touch taps and the panel layout (review fix 2026-11-30)
// At fit zoom on a 390 px screen a board is about 3 x 1.5 px: a tap must arm
// it, a second tap on another board creates the cable, Esc / a tap on the
// floor / a second tap on the same board disarm, a jittery tap (< 8 px) is
// still a tap, and the Cavi panel never covers the plan nor the side panel.
async function checkPhoneCables(browser) {
  const problems = [];
  const context = await browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 1, hasTouch: true });
  const errors = [];
  const page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push('phone cables console: ' + m.text()); });
  page.on('pageerror', (e) => errors.push('phone cables pageerror: ' + e.message));
  await page.goto(pathToFileURL(indexPath).href);
  await page.waitForFunction(() => window.EC && window.EC.ready === true, null, { timeout: 15000 });
  await page.evaluate(() => { window.EC.files.reset(true); window.EC.setMode('top'); });
  const box = (sel) => page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el || el.hidden || getComputedStyle(el).display === 'none') return null;
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  }, sel);
  const inside = (b) => !!b && b.left >= 0 && b.top >= 0 && b.right <= 390 + 0.5 && b.bottom <= 800 + 0.5;
  const meets = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

  // The "Cavi" button fits on the screen and a real tap turns the tool on.
  const btn = await box('#toolbar [data-tool="cables"]');
  if (!inside(btn)) problems.push('phone: the "Cavi" button is not fully on screen: ' + JSON.stringify(btn));
  if (btn) await page.touchscreen.tap((btn.left + Math.min(btn.right, 390)) / 2, (btn.top + btn.bottom) / 2);
  if (!(await page.evaluate(() => window.EC.editor.isCablesActive()))) {
    problems.push('phone: a tap on "Cavi" did not turn the tool on');
    await page.evaluate(() => window.EC.editor.setCablesActive(true));
  }
  const st = () => page.evaluate(() => {
    const EC = window.EC;
    const el = document.getElementById('cable-status');
    const src = EC.api.scene.getObjectByName('cableSource');
    return {
      status: el.textContent,
      statusShown: getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().height > 0,
      armed: typeof EC.editor.armedCableSource === 'function' ? EC.editor.armedCableSource() : 'n/a',
      sourceShown: !!src && src.visible && src.parent.visible,
      cables: (EC.state.layout.cables || []).map((c) => c.fromBoardId + '>' + c.toBoardId)
    };
  });
  let s = await st();
  if (!s.status || !/tocca|trascina/i.test(s.status) || !s.statusShown) problems.push('phone: no visible Cavi instruction in the status line after activation: ' + JSON.stringify(s));

  const ids = await page.evaluate(() => {
    const EC = window.EC;
    return { a: EC.editor.addBoard('s9', 62.1, 9.8), b: EC.editor.addBoard('s8', 55.3, 9.8) };
  });
  if (!ids.a || !ids.b) { fail('phone cables setup: addBoard failed ' + JSON.stringify(ids)); await context.close(); return; }
  const at = (id) => page.evaluate((bid) => {
    const EC = window.EC;
    const b = EC.state.layout.boards.find((x) => x.id === bid);
    const v = new THREE.Vector3(b.x, b.h, b.z).project(EC.getActiveCamera());
    const r = document.getElementById('view').getBoundingClientRect();
    const p = { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
    p.onCanvas = document.elementFromPoint(p.x, p.y) === document.getElementById('view');
    return p;
  }, id);
  const ppm = await page.evaluate(() => { const t = window.EC.nav.topCamera; return document.getElementById('view').clientWidth * t.zoom / (t.right - t.left); });
  const tap = (p, dx, dy) => page.touchscreen.tap(p.x + (dx || 0), p.y + (dy || 0));
  // Synthetic touch pointer sequence: down, moves, up (page.touchscreen has no move).
  const touchPath = (pts) => page.evaluate((list) => {
    const c = document.getElementById('view');
    const ev = (type, p) => c.dispatchEvent(new PointerEvent(type, { pointerId: 31, pointerType: 'touch', isPrimary: true, clientX: p[0], clientY: p[1], buttons: type === 'pointerup' ? 0 : 1, bubbles: true, cancelable: true }));
    ev('pointerdown', list[0]);
    for (let i = 1; i < list.length - 1; i++) ev('pointermove', list[i]);
    ev('pointerup', list[list.length - 1]);
  }, pts);
  const pm = await at('main-2');
  const pa = await at(ids.a);
  const pb = await at(ids.b);
  for (const [n, p] of [['main-2', pm], ['A', pa], ['B', pb]]) if (!p.onCanvas) problems.push('phone: board ' + n + ' is covered by a panel at ' + JSON.stringify(p));

  // Tap main-2: armed, instruction shown, source highlighted; Esc disarms.
  await tap(pm);
  s = await st();
  if (s.armed !== 'main-2' || s.status !== 'Tocca il quadretto da alimentare' || !s.sourceShown) problems.push('phone: a tap on main-2 did not arm it: ' + JSON.stringify(s));
  await page.screenshot({ path: phoneArmedPath });
  await page.keyboard.press('Escape');
  s = await st();
  if (s.armed !== null || s.sourceShown) problems.push('phone: Esc did not disarm the source: ' + JSON.stringify(s));

  // Tap main-2 then tap A (4 px off its centre): cable main-2 -> A.
  await tap(pm);
  await tap(pa, 4, -3);
  s = await st();
  if (JSON.stringify(s.cables) !== JSON.stringify(['main-2>' + ids.a]) || s.armed !== null) problems.push('phone: tap-tap main-2 -> A did not create the cable: ' + JSON.stringify(s));

  // A jittery tap (5 px drift) on A still arms it; a tap 10 px off B connects.
  await touchPath([[pa.x, pa.y], [pa.x + 3, pa.y + 2], [pa.x + 5, pa.y + 3], [pa.x + 5, pa.y + 3]]);
  s = await st();
  if (s.armed !== ids.a) problems.push('phone: a jittery tap (5 px) on A did not arm it: ' + JSON.stringify(s));
  await tap(pb, 10, 0);
  s = await st();
  if (!s.cables.includes(ids.a + '>' + ids.b) || s.armed !== null) problems.push('phone: tap A then a tap 10 px off B did not create A -> B: ' + JSON.stringify(s));

  // Tapping the armed board again disarms it; a tap on empty floor too.
  await tap(pb);
  await tap(pb);
  s = await st();
  if (s.armed !== null || s.cables.length !== 2) problems.push('phone: a second tap on the armed board did not disarm it: ' + JSON.stringify(s));
  await tap(pb);
  await tap(pb, 0, -40); // aisle between the stand rows
  s = await st();
  if (s.armed !== null || s.cables.length !== 2) problems.push('phone: a tap on empty floor did not disarm: ' + JSON.stringify(s));

  // Armed through a pan and a pinch (final fix 2026-11-30): arm A, pan on the
  // floor, pinch (the second finger lands on B), then a tap on B connects;
  // only a real tap on empty floor disarms.
  await page.evaluate(([a, b]) => { const EC = window.EC; const c = EC.state.layout.cables.find((k) => k.fromBoardId === a && k.toBoardId === b); EC.editor.removeCable(c.id); }, [ids.a, ids.b]);
  await tap(pa);
  const floor = { x: pb.x, y: pb.y - 40 };
  await touchPath([[floor.x, floor.y], [floor.x + 20, floor.y + 4], [floor.x + 45, floor.y + 8], [floor.x + 60, floor.y + 10]]);
  s = await st();
  if (s.armed !== ids.a || s.status !== 'Tocca il quadretto da alimentare') problems.push('phone: a pan on the floor disarmed the source: ' + JSON.stringify(s));
  const pinchFrom = await at(ids.b);
  await page.evaluate(([f, b]) => {
    const c = document.getElementById('view');
    const ev = (type, id, x, y) => c.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: id === 41, clientX: x, clientY: y, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, cancelable: true }));
    ev('pointerdown', 41, f.x, f.y);
    ev('pointerdown', 42, b.x, b.y); // second finger lands on a board
    for (let i = 1; i <= 5; i++) { ev('pointermove', 41, f.x - 6 * i, f.y - 4 * i); ev('pointermove', 42, b.x + 6 * i, b.y + 4 * i); }
    ev('pointerup', 42, b.x + 30, b.y + 20);
    ev('pointerup', 41, f.x - 30, f.y - 20);
  }, [{ x: pinchFrom.x - 40, y: pinchFrom.y - 40 }, pinchFrom]);
  s = await st();
  if (s.armed !== ids.a || s.status !== 'Tocca il quadretto da alimentare' || s.cables.length !== 1) problems.push('phone: a pinch (second finger on a board) disarmed the source or made a cable: ' + JSON.stringify(s));
  const pb2 = await at(ids.b);
  if (!pb2.onCanvas) problems.push('phone: after pan / pinch board B is covered at ' + JSON.stringify(pb2));
  await tap(pb2);
  s = await st();
  if (!s.cables.includes(ids.a + '>' + ids.b) || s.armed !== null) problems.push('phone: after pan and pinch a tap on B did not connect A -> B: ' + JSON.stringify(s));
  await page.click('#toolbar [data-mode="top"]'); // a second "Dall'alto": back to the fitted view
  await tap(pb);
  await tap(pb, 0, -40);
  s = await st();
  if (s.armed !== null) problems.push('phone: after the pinch check a tap on empty floor did not disarm: ' + JSON.stringify(s));
  console.log('phone cables: armed through pan + pinch, then tap -> ' + JSON.stringify(s.cables));

  // A drag that ends back on its source board says so.
  await touchPath([[pb.x, pb.y], [pb.x + 20, pb.y - 30], [pb.x + 1, pb.y], [pb.x + 1, pb.y]]);
  s = await st();
  if (s.cables.length !== 2 || !/altro quadr/i.test(s.status)) problems.push('phone: a drag back onto its own board is silent: ' + JSON.stringify(s));

  // Mouse clicks use the same tap-to-connect: an error stays in the status line.
  await page.mouse.click(pa.x, pa.y);
  await page.mouse.click(pb.x, pb.y);
  s = await st();
  if (s.armed !== null || s.status !== 'Quadro già alimentato da un altro cavo') problems.push('phone: click A, click fed B did not report the error: ' + JSON.stringify(s));
  await page.evaluate(([a, b]) => { const EC = window.EC; const c = EC.state.layout.cables.find((k) => k.fromBoardId === a && k.toBoardId === b); if (c) EC.editor.removeCable(c.id); }, [ids.a, ids.b]);
  await page.mouse.click(pa.x, pa.y);
  await page.mouse.click(pb.x, pb.y);
  s = await st();
  if (!s.cables.includes(ids.a + '>' + ids.b) || s.armed !== null) problems.push('phone: mouse click A then click B did not create A -> B: ' + JSON.stringify(s));

  // A reset (load path) while a source is armed disarms it.
  await tap(pm);
  await page.evaluate(() => window.EC.files.reset(true));
  s = await st();
  if (s.armed !== null || s.sourceShown) problems.push('phone: reset did not disarm the armed source: ' + JSON.stringify(s));

  // ---- panel layout: many boards (long lists, many warnings) ----
  await page.evaluate(() => {
    const EC = window.EC;
    const made = [];
    ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9'].forEach((sid) => {
      const ws = EC.state.layout.walls.filter((w) => w.standId === sid);
      const x = ws.reduce((t, w) => t + w.x1 + w.x2, 0) / (2 * ws.length);
      const z = ws.reduce((t, w) => t + w.z1 + w.z2, 0) / (2 * ws.length);
      for (const dx of [-0.8, 0.8]) made.push(EC.editor.addBoard(sid, x + dx, z));
    });
    EC.editor.setCablesActive(true);
    made.filter(Boolean).slice(0, 4).forEach((id) => EC.editor.addCable('main-1', id));
  });
  const panel = await box('#cables-panel');
  const side = await box('#side-panel');
  if (!panel || !side) problems.push('phone: Cavi panel or side panel not visible: ' + JSON.stringify({ panel, side }));
  else {
    if (!inside(panel)) problems.push('phone: the Cavi panel leaves the screen: ' + JSON.stringify(panel));
    if (!inside(side)) problems.push('phone: the side panel leaves the screen: ' + JSON.stringify(side));
    if (meets(panel, side)) problems.push('phone: the Cavi panel covers the side panel (warnings): ' + JSON.stringify({ panel, side }));
    if (!(side.height >= 0.39 * 800)) problems.push('phone layout check not loaded: side panel only ' + side.height + ' px high');
  }
  const pm2 = await at('main-1');
  if (!pm2.onCanvas) problems.push('phone: with long lists the Cavi panel covers the plan (main-1 at ' + JSON.stringify(pm2) + ')');
  await page.screenshot({ path: phoneCablesPath });
  console.log('phone cables: ' + ppm.toFixed(2) + ' px/m; panel ' + JSON.stringify(panel) + ', side ' + JSON.stringify(side) + '; screenshot ' + phoneCablesPath);
  problems.push(...errors);
  await context.close();
  for (const p of problems) fail(p);
}

// ---- legacy autosave / files without joints (review fix 2026-11-30) ---------
async function checkLegacyJoints(browser) {
  const problems = [];
  const { initialLayout } = require(path.resolve(here, '..', 'js', 'config.js'));
  const legacy = initialLayout();
  legacy.walls = legacy.walls.map((w) => { const o = Object.assign({}, w); delete o.j1; delete o.j2; return o; });
  const legacyText = JSON.stringify(legacy);
  const want = "Angoli degli stand ricollegati (36 punti d'incontro)";
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const errors = [];
  const page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push('legacy console: ' + m.text()); });
  page.on('pageerror', (e) => errors.push('legacy pageerror: ' + e.message));
  // Seed the legacy autosave from another file:// page of the same origin (no
  // app running there, so nothing overwrites it). Not with an init script: a
  // Web Storage access at document start of the reloaded page sometimes sees
  // a stale / empty storage in Chromium, so a "seed once" guard re-seeded the
  // legacy layout on the reload (the old flake; see the final-wave report).
  await page.goto(pathToFileURL(path.resolve(here, '..', 'js', 'config.js')).href);
  await page.evaluate((t) => localStorage.setItem('espocentro-padiglione-a-v1-autosave', t), legacyText);
  await page.goto(pathToFileURL(indexPath).href);
  await page.waitForFunction(() => window.EC && window.EC.ready === true, null, { timeout: 15000 });
  const joints = () => page.evaluate(() => window.EC.editorCore.joints(window.EC.state.layout).length);
  const status = () => page.evaluate(() => document.getElementById('status').textContent);
  // Boot restore from a legacy autosave.
  let n = await joints();
  let st = await status();
  if (n !== 36) problems.push('legacy autosave restored with ' + n + ' joints, expected 36');
  if (st !== want) problems.push('legacy autosave restore: status ' + JSON.stringify(st));
  // Wait for the migrated autosave itself (not a fixed delay).
  const storedJoints = () => page.evaluate(() => {
    try { return JSON.parse(localStorage.getItem(window.EC.files.AUTOSAVE_KEY)).walls.filter((w) => w.j1 && w.j2).length; } catch (e) { return -1; }
  });
  await page.waitForFunction(() => {
    try { return JSON.parse(localStorage.getItem(window.EC.files.AUTOSAVE_KEY)).walls.filter((w) => w.j1 && w.j2).length === 36; } catch (e) { return false; }
  }, null, { timeout: 5000 }).catch(() => {});
  const stored = await storedJoints();
  if (stored !== 36) problems.push('the autosave after the migration carries ' + stored + ' walls with joints, expected 36');
  // A stretch of a corner now carries the linked wall along.
  const follow = await page.evaluate(() => {
    const EC = window.EC;
    EC.editor.stretchWall('s1-w1', 2, 9.7, 6.2);
    const a = EC.state.layout.walls.find((w) => w.id === 's1-w1');
    const b = EC.state.layout.walls.find((w) => w.id === 's1-w2');
    return a.x2 === b.x1 && a.z2 === b.z1 && b.z1 === 6.2;
  });
  if (!follow) problems.push('migrated corners are not joined: stretching s1-w1 left s1-w2 behind');
  // Reload right away (the stretch is < 500 ms old, its debounced autosave
  // has not run): the pagehide flush stores it, and the migrated autosave is
  // restored as is, silently.
  await page.reload();
  await page.waitForFunction(() => window.EC && window.EC.ready === true, null, { timeout: 15000 });
  st = await status();
  n = await joints();
  if (st !== '' || n !== 36) problems.push('second boot of the migrated autosave: status ' + JSON.stringify(st) + ', ' + n + ' joints');
  const kept = await page.evaluate(() => window.EC.state.layout.walls.find((w) => w.id === 's1-w1').z2);
  if (kept !== 6.2) problems.push('the stretch made just before the reload was lost (pagehide flush): s1-w1 z2 = ' + kept);
  // Carica da file / Carica of a legacy layout: joints back, one status line.
  const viaText = await page.evaluate((t) => { const ok = window.EC.files.loadText(t, true); return { ok, status: document.getElementById('status').textContent }; }, legacyText);
  n = await joints();
  if (!viaText.ok || n !== 36 || !viaText.status.includes(want) || !/caricata/i.test(viaText.status)) problems.push('loadText of a legacy file: ' + JSON.stringify(viaText) + ', ' + n + ' joints');
  const viaSlot = await page.evaluate((t) => {
    localStorage.setItem(window.EC.STORAGE_KEY, t);
    window.EC.files.reset(true);
    const ok = window.EC.files.load(true);
    return { ok, status: document.getElementById('status').textContent };
  }, legacyText);
  n = await joints();
  if (!viaSlot.ok || n !== 36 || !viaSlot.status.includes(want)) problems.push('Carica of a legacy save: ' + JSON.stringify(viaSlot) + ', ' + n + ' joints');
  // Loading a layout that has joints says nothing about them.
  const plain = await page.evaluate(() => { window.EC.files.save(); window.EC.files.load(true); return document.getElementById('status').textContent; });
  if (/ricollegati/.test(plain)) problems.push('Carica of a layout with joints mentions the migration: ' + JSON.stringify(plain));
  console.log('legacy joints: boot "' + want + '", autosave ' + stored + ' linked walls; Carica: ' + JSON.stringify(viaSlot.status));
  problems.push(...errors);
  await context.close();
  for (const p of problems) fail(p);
}

// ---- grayscale structure, coloured boards, WC doors (2026-11-30) ------------
async function checkGrayscaleAndWcDoors(page) {
  const problems = [];
  await page.evaluate(() => {
    const EC = window.EC;
    EC.files.reset(true);
    EC.setMode('top');
    const fed = EC.editor.addBoard('s1', 6.6, 8.0);
    EC.editor.addBoard('s1', 8.9, 11.5);
    EC.editor.addCable('main-1', fed); // a live cable and lit LEDs: exempt ('cable', 'boardLed'), nothing else
    EC.editor.addBoard('s2', 13.4, 5.6); // in the aisle in front of s2: seen from the walk view
    const id = EC.editor.addBoard('s5', 34.0, 7.6);
    EC.editor.setBoardsActive(true);
    EC.editor.selectBoard(id);
    EC.api.render();
  });
  const r = await page.evaluate(() => {
    const EC = window.EC;
    const api = EC.api;
    const out = { problems: [], meshes: 0, canvases: 0, pixels: 0, skipped: {}, boards: { main: 0, stand: 0 } };
    const SKIP = ['board', 'boardLed', 'cable', 'boardOverlay', 'warningMarker', 'warningsOverlay'];
    const skipKind = (o) => { for (let p = o; p; p = p.parent) if (SKIP.includes(p.userData && p.userData.kind)) return p.userData.kind; return null; };
    const hex = (c) => c.getHex().toString(16).padStart(6, '0');
    const grey = (c) => Math.abs(c.r - c.g) < 1e-6 && Math.abs(c.g - c.b) < 1e-6;
    const name = (o) => (o.userData.kind || o.name || o.type);
    if (api.scene.background && api.scene.background.isColor && !grey(api.scene.background)) out.problems.push('scene background is not grey: #' + hex(api.scene.background));
    const seen = new Set();
    const scratch = document.createElement('canvas');
    const sg = scratch.getContext('2d', { willReadFrequently: true });
    function checkCanvas(img, who) {
      if (seen.has(img)) return;
      seen.add(img);
      out.canvases++;
      scratch.width = img.width;
      scratch.height = img.height;
      sg.clearRect(0, 0, img.width, img.height);
      sg.drawImage(img, 0, 0);
      const px = sg.getImageData(0, 0, img.width, img.height).data;
      let bad = 0;
      let first = null;
      for (let i = 0; i < px.length; i += 4) {
        out.pixels++;
        if (Math.abs(px[i] - px[i + 1]) > 2 || Math.abs(px[i + 1] - px[i + 2]) > 2) { bad++; if (!first) first = [px[i], px[i + 1], px[i + 2]]; }
      }
      if (bad) out.problems.push('canvas texture of ' + who + ' has ' + bad + ' coloured pixels, e.g. rgb(' + first + ')');
    }
    api.scene.traverse((o) => {
      const sk = skipKind(o);
      if (sk) { out.skipped[sk] = (out.skipped[sk] || 0) + (o.material ? 1 : 0); return; }
      if (o.isLight) {
        if (!grey(o.color)) out.problems.push('light ' + o.type + ' is tinted: #' + hex(o.color));
        if (o.groundColor && !grey(o.groundColor)) out.problems.push('light ' + o.type + ' ground is tinted: #' + hex(o.groundColor));
      }
      if (!o.material) return;
      out.meshes++;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (m.color && !grey(m.color)) out.problems.push(name(o) + ' colour is not grey: #' + hex(m.color));
        if (m.emissive && !grey(m.emissive)) out.problems.push(name(o) + ' emissive is not grey: #' + hex(m.emissive));
        for (const k of ['map', 'emissiveMap', 'alphaMap']) {
          const t = m[k];
          if (!t) continue;
          if (t.image instanceof HTMLCanvasElement) checkCanvas(t.image, name(o));
          else out.problems.push(name(o) + '.' + k + ' is not a canvas texture');
        }
      }
    });
    out.problems = [...new Set(out.problems)]; // one line per distinct colour problem
    // Boards: the only coloured objects.
    api.root.boards.traverse((o) => {
      if (!o.isMesh || o.userData.kind !== 'board') return;
      const c = o.material.color.getHex();
      const R = (c >> 16) & 255;
      const G = (c >> 8) & 255;
      const B = c & 255;
      if (o.userData.boardKind === 'main') {
        out.boards.main++;
        if (!(B - Math.max(R, G) >= 100)) out.problems.push('main board ' + o.userData.boardId + ' not blue-dominant: #' + hex(o.material.color));
      } else {
        out.boards.stand++;
        if (!(R > G && G > B && R - B >= 150)) out.problems.push('stand board ' + o.userData.boardId + ' not orange: #' + hex(o.material.color));
      }
    });
    if (out.boards.main !== 2 || out.boards.stand !== 4) out.problems.push('expected 2 main + 4 stand boards, got ' + JSON.stringify(out.boards));
    // The selected-board highlight stays a colour.
    let hl = null;
    api.scene.traverse((o) => { if (o.isMesh && o.userData.kind === 'boardOverlay') hl = o; });
    if (!hl) out.problems.push('board highlight mesh missing');
    else if (grey(hl.material.color)) out.problems.push('board highlight is grey: #' + hex(hl.material.color));
    // Walk collision: the old WC block area is free, the bar still blocks.
    const C = EC.CONFIG;
    const obstacles = typeof EC.nav.obstacles === 'function' ? EC.nav.obstacles() : [];
    if (typeof EC.nav.obstacles !== 'function') out.problems.push('EC.nav.obstacles is not a function');
    else if (obstacles.length !== 4) out.problems.push('walk obstacles: expected the 4 bar sides, got ' + obstacles.length);
    const walls = EC.state.layout.walls.concat(obstacles);
    for (const w of C.wcs) {
      const p = EC.moveWithCollision({ x: w.x, z: 15 }, { x: 0, z: 5 }, walls, C.hall);
      if (Math.abs(p.z - (C.hall.width - 0.3)) > 1e-6 || Math.abs(p.x - w.x) > 1e-6) out.problems.push('walker blocked in the old ' + w.id + ' area: ' + JSON.stringify(p));
    }
    const pb = EC.moveWithCollision({ x: C.bar.x, z: 15 }, { x: 0, z: 5 }, walls, C.hall);
    if (pb.z > C.bar.z - C.bar.d / 2 - 0.3 + 1e-6) out.problems.push('bar no longer blocks the walker: ' + JSON.stringify(pb));
    return out;
  });
  problems.push(...r.problems);
  console.log('grayscale: ' + r.meshes + ' non-board objects, ' + r.canvases + ' canvas textures, ' + r.pixels + ' pixels checked; skipped ' + JSON.stringify(r.skipped) + '; boards ' + JSON.stringify(r.boards));

  await page.click('#toolbar [data-mode="top"]'); // fitted view, boards tool still on
  await page.screenshot({ path: greyTopPath });
  console.log('grayscale top view: ' + greyTopPath);
  await page.evaluate(() => {
    const EC = window.EC;
    EC.editor.setBoardsActive(false);
    EC.setMode('walk');
    const cam = EC.api.camera;
    cam.position.set(9.5, 1.7, 2.2);
    cam.lookAt(14.5, 1.0, 6.5); // the s2 board in the aisle, stands s2/s3 behind it
    EC.api.render();
  });
  await page.screenshot({ path: greyWalkPath });
  console.log('grayscale walk view: ' + greyWalkPath);
  await page.evaluate(() => {
    const EC = window.EC;
    const cam = EC.api.camera;
    cam.position.set(4.6, 1.7, 15.4);
    cam.lookAt(2.6, 1.3, 19.5); // WC door wc-1 and main board main-1 beside it
    EC.api.render();
  });
  await page.screenshot({ path: wcDoorPath });
  console.log('WC door view: ' + wcDoorPath);
  for (const p of problems) fail(p);
}

// ---- power network: "Cavi" tool, cables, LEDs (2026-11-30) -------------------
async function checkCables(page) {
  const problems = [];
  const have = await page.evaluate(() => {
    const e = window.EC.editor;
    return {
      api: !!e && ['addCable', 'removeCable', 'selectCable', 'isCablesActive', 'setCablesActive'].every((k) => typeof e[k] === 'function'),
      compute: !!window.EC.power && typeof window.EC.power.compute === 'function',
      ui: ['#toolbar [data-tool="cables"]', '#cables-panel', '#delete-cable', '#cable-status', '#cable-list', '#power-list', '#board-power']
        .filter((s) => !document.querySelector(s))
    };
  });
  if (!have.api) fail('EC.editor cable API missing (addCable, removeCable, selectCable, isCablesActive, setCablesActive)');
  if (!have.compute) fail('EC.power.compute is not a function');
  if (have.ui.length) fail('missing cable UI elements: ' + have.ui.join(', '));
  if (!have.api || !have.compute || have.ui.length) return;

  const vis = (sel) => page.evaluate((s) => { const el = document.querySelector(s); if (!el || el.hidden) return false; const r = el.getBoundingClientRect(); return getComputedStyle(el).display !== 'none' && r.width > 0 && r.height > 0; }, sel);
  const screenOf = (x, z, y) => page.evaluate(([px, pz, py]) => {
    const v = new THREE.Vector3(px, py, pz).project(window.EC.getActiveCamera());
    const r = document.getElementById('view').getBoundingClientRect();
    return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
  }, [x, z, y === undefined ? 0 : y]);
  const boardAt = async (id) => {
    const b = await page.evaluate((bid) => window.EC.state.layout.boards.find((x) => x.id === bid), id);
    return screenOf(b.x, b.z, b.h);
  };
  // LED and cable meshes as they are drawn now.
  const look = () => page.evaluate(() => {
    const EC = window.EC;
    const leds = {};
    const cables = {};
    EC.api.scene.traverse((o) => {
      if (!o.isMesh) return;
      if (o.userData.kind === 'boardLed') leds[o.userData.boardId] = { color: o.material.color.getHex(), emissive: o.material.emissive ? o.material.emissive.getHex() : 0, y: o.position.y };
      if (o.userData.kind === 'cable') cables[o.userData.cableId] = { color: o.material.color.getHex(), emissive: o.material.emissive ? o.material.emissive.getHex() : 0, y: o.position.y, r: o.geometry.parameters.radiusTop, len: o.geometry.parameters.height };
    });
    const t = EC.nav.topCamera;
    return {
      leds, cables,
      layoutCables: (EC.state.layout.cables || []).map((c) => Object.assign({}, c)),
      powered: EC.power.compute().powered,
      selection: EC.state.selection,
      status: document.getElementById('cable-status').textContent,
      statusChildren: document.getElementById('cable-status').children.length,
      cableList: Array.from(document.querySelectorAll('#cable-list li')).map((li) => li.textContent),
      powerList: Array.from(document.querySelectorAll('#power-list li')).map((li) => li.textContent),
      warnings: Array.from(document.querySelectorAll('#warnings-list li')).map((li) => li.textContent),
      warningsCount: document.getElementById('warnings-count').textContent,
      markers: EC.api.scene.getObjectByName('warningsOverlay').children.length,
      centre: { x: t.position.x, z: t.position.z },
      active: EC.editor.isCablesActive(),
      walls: EC.editor.isActive(),
      boards: EC.editor.isBoardsActive()
    };
  });
  const rgb = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
  const isGreen = (h) => { const [r, g, b] = rgb(h); return g >= 150 && g - Math.max(r, b) >= 80; };
  const isYellow = (h) => { const [r, g, b] = rgb(h); return r >= 200 && g >= 170 && b <= 90; };
  const isDarkBrown = (h) => { const [r, g, b] = rgb(h); return r < 140 && r > g && g >= b && r - b >= 30; };
  const ledOn = (s, id) => !!s.leds[id] && isGreen(s.leds[id].color) && isGreen(s.leds[id].emissive);
  const ledOff = (s, id) => !!s.leds[id] && !isGreen(s.leds[id].color) && !isGreen(s.leds[id].emissive);

  // ---- tool button: top view only, exclusive with Pareti and Quadretti ----
  await page.evaluate(() => {
    const EC = window.EC;
    EC.files.reset(true);
    EC.setMode('walk');
  });
  if (await vis('#toolbar [data-tool="cables"]')) problems.push('"Cavi" visible in walk mode');
  await page.click('#toolbar [data-mode="top"]');
  await page.click('#toolbar [data-mode="top"]'); // second click: the fitted view
  if (!(await vis('#toolbar [data-tool="cables"]'))) problems.push('"Cavi" not visible in top view');
  if (await vis('#cables-panel')) problems.push('cables panel visible before "Cavi" is clicked');
  await page.click('#toolbar [data-tool="walls"]');
  await page.click('#toolbar [data-tool="cables"]');
  let s = await look();
  if (!s.active || s.walls || s.boards || !(await vis('#cables-panel'))) problems.push('"Cavi" did not take over from "Pareti": ' + JSON.stringify({ a: s.active, w: s.walls, b: s.boards }));
  await page.click('#toolbar [data-tool="boards"]');
  s = await look();
  if (s.active || !s.boards) problems.push('"Quadretti" did not take over from "Cavi"');
  await page.click('#toolbar [data-tool="cables"]');
  s = await look();
  if (!s.active || s.boards) problems.push('"Cavi" did not take over from "Quadretti"');
  await page.click('#toolbar [data-tool="walls"]');
  s = await look();
  if (s.active || !s.walls) problems.push('"Pareti" did not take over from "Cavi"');
  await page.click('#toolbar [data-tool="cables"]');
  const again = await page.evaluate(() => window.EC.initCables(document.getElementById('view'), document.getElementById('toolbar')) === window.EC.editor);
  if (!again) problems.push('initCables called twice did not return the existing EC.editor');

  // ---- three stand boards: A in s9, B in s8, C alone in s7 (right half of the
  // plan: the side panel at the bottom left grows with the warnings) ----
  const ids = await page.evaluate(() => {
    const EC = window.EC;
    return { a: EC.editor.addBoard('s9', 62.1, 9.8), b: EC.editor.addBoard('s8', 55.3, 9.8), c: EC.editor.addBoard('s7', 48.5, 9.8) };
  });
  if (!ids.a || !ids.b || !ids.c) { fail('test setup: addBoard failed ' + JSON.stringify(ids)); return; }
  s = await look();
  for (const id of [ids.a, ids.b, ids.c]) if (!ledOff(s, id)) problems.push('LED of unconnected ' + id + ' is not off: ' + JSON.stringify(s.leds[id]));
  for (const id of ['main-1', 'main-2']) if (!ledOn(s, id)) problems.push('LED of main board ' + id + ' is not lit: ' + JSON.stringify(s.leds[id]));
  if (s.leds[ids.a] && !(s.leds[ids.a].y > 1.2)) problems.push('LED not on top of the board: y=' + s.leds[ids.a].y);
  const unp = s.warnings.filter((t) => t.startsWith('Quadretto non alimentato: '));
  if (JSON.stringify(unp.sort()) !== JSON.stringify(['Quadretto non alimentato: ' + ids.a, 'Quadretto non alimentato: ' + ids.b, 'Quadretto non alimentato: ' + ids.c].sort())) problems.push('unpowered boards not listed in the warnings: ' + JSON.stringify(s.warnings));
  if (s.warningsCount !== '0' || s.markers !== 0) problems.push('unpowered boards counted as blocking warnings: count ' + s.warningsCount + ', markers ' + s.markers);
  const infoRed = await page.evaluate(() => {
    const li = Array.from(document.querySelectorAll('#warnings-list li')).find((x) => x.textContent.startsWith('Quadretto non alimentato'));
    return li ? getComputedStyle(li).color : null;
  });
  if (infoRed === 'rgb(255, 138, 128)') problems.push('the unpowered-board line is styled as a blocking (red) warning');

  // ---- real mouse drag: main-2 -> A creates a cable and lights A ----
  const centre0 = s.centre;
  let from = await boardAt('main-2');
  let to = await boardAt(ids.a);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 6 });
  const rubber = await page.evaluate(() => {
    const o = window.EC.api.scene.getObjectByName('cableRubber');
    return o ? { visible: o.visible && o.parent.visible, grey: Math.abs(o.material.color.r - o.material.color.g) < 1e-6 && Math.abs(o.material.color.g - o.material.color.b) < 1e-6 } : null;
  });
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  s = await look();
  if (!rubber || !rubber.visible) problems.push('no rubber-band line while dragging a cable: ' + JSON.stringify(rubber));
  else if (!rubber.grey) problems.push('rubber-band line is not a neutral grey');
  if (Math.abs(s.centre.x - centre0.x) > 1e-9 || Math.abs(s.centre.z - centre0.z) > 1e-9) problems.push('top view panned while dragging a cable');
  const c1 = s.layoutCables[0];
  if (s.layoutCables.length !== 1 || !c1 || c1.fromBoardId !== 'main-2' || c1.fromPort !== 0 || c1.toBoardId !== ids.a || c1.toPort !== 0) problems.push('mouse drag main-2 -> A did not create the cable: ' + JSON.stringify(s.layoutCables));
  if (!c1) { for (const p of problems) fail(p); return; }
  if (!ledOn(s, ids.a)) problems.push('LED of A not lit after the cable: ' + JSON.stringify(s.leds[ids.a]));
  if (!ledOff(s, ids.b)) problems.push('LED of B lit without a cable');
  const m1 = c1 && s.cables[c1.id];
  if (!m1) problems.push('no cable mesh for ' + (c1 && c1.id));
  else {
    if (!isYellow(m1.color) || !isYellow(m1.emissive)) problems.push('live cable is not bright yellow: ' + JSON.stringify(m1));
    if (!(m1.r >= 0.015 && m1.r <= 0.03)) problems.push('cable radius ' + m1.r + ' is not about 2 cm');
    if (!(m1.y > 0 && m1.y <= 0.08)) problems.push('cable does not lie on the floor: y=' + m1.y);
  }
  const len1 = await page.evaluate((c) => window.EC.powerCore.cableLength(window.EC.state.layout, c), c1);
  const expect1 = 'main-2 → ' + ids.a + ': ' + len1.toFixed(2).replace('.', ',') + ' m';
  if (JSON.stringify(s.cableList) !== JSON.stringify([expect1])) problems.push('cable list ' + JSON.stringify(s.cableList) + ' != ' + JSON.stringify([expect1]));
  if (!s.powerList.includes(ids.a + ': Alimentato da main-2') || !s.powerList.includes(ids.b + ': Non alimentato')) problems.push('board power list: ' + JSON.stringify(s.powerList));
  if (s.warnings.includes('Quadretto non alimentato: ' + ids.a)) problems.push('powered board A still listed as unpowered');

  // ---- invalid drops: Italian error in the status line, nothing created ----
  from = await boardAt(ids.b);
  to = await boardAt('main-2');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
  s = await look();
  if (s.layoutCables.length !== 1) problems.push('a cable into a main board was created');
  if (s.status !== 'Il quadro principale non ha ingressi' || s.statusChildren) problems.push('drop on a main board: status ' + JSON.stringify(s.status));
  from = await boardAt(ids.b);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 15, from.y + 160, { steps: 6 }); // empty floor in the aisle
  await page.mouse.up();
  s = await look();
  if (s.layoutCables.length !== 1 || !/quadr/i.test(s.status)) problems.push('drop on empty floor: ' + JSON.stringify({ n: s.layoutCables.length, status: s.status }));
  // Second cable into A's input: refused.
  const dup = await page.evaluate((a) => window.EC.editor.addCable('main-1', a), ids.a);
  s = await look();
  if (dup !== null || s.status !== 'Quadro già alimentato da un altro cavo') problems.push('second cable into A: ' + JSON.stringify({ dup, status: s.status }));

  // ---- chain main-2 -> A -> B powers B ----
  from = await boardAt(ids.a);
  to = await boardAt(ids.b);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
  s = await look();
  const c2 = s.layoutCables.find((c) => c.fromBoardId === ids.a);
  if (!c2 || c2.toBoardId !== ids.b || s.status !== '') problems.push('drag A -> B did not create the chained cable: ' + JSON.stringify({ cables: s.layoutCables, status: s.status }));
  if (!ledOn(s, ids.b)) problems.push('LED of B not lit through the chain main-2 -> A -> B');
  if (!s.powered.includes(ids.b) || !s.powerList.includes(ids.b + ': Alimentato da main-2')) problems.push('B not fed by main-2 through A: ' + JSON.stringify(s.powerList));
  if (c2 && s.cables[c2.id] && !isYellow(s.cables[c2.id].color)) problems.push('chained live cable not yellow');
  if (!ledOff(s, ids.c) || !s.warnings.includes('Quadretto non alimentato: ' + ids.c)) problems.push('C should stay unpowered and listed');

  // Selecting a board in "Quadretti" shows the same state text.
  await page.evaluate((b) => { window.EC.editor.setBoardsActive(true); window.EC.editor.selectBoard(b); }, ids.b);
  const bp = await page.evaluate(() => document.getElementById('board-power').textContent);
  if (bp !== 'Alimentato da main-2') problems.push('boards panel power text for B: ' + JSON.stringify(bp));
  await page.evaluate((c) => window.EC.editor.selectBoard(c), ids.c);
  if ((await page.evaluate(() => document.getElementById('board-power').textContent)) !== 'Non alimentato') problems.push('boards panel power text for C is not "Non alimentato"');
  await page.click('#toolbar [data-tool="cables"]');
  if (await page.evaluate(() => window.EC.editor.isBoardsActive())) problems.push('"Cavi" did not switch "Quadretti" off');

  // Screenshot: top view with 3 boards and 2 cables, C unpowered.
  await page.screenshot({ path: cablesTopPath });
  console.log('cables top view: ' + cablesTopPath);

  // Leak check with cables, fitted top view (everything drawn).
  const leak = await page.evaluate(() => {
    const EC = window.EC;
    EC.api.render();
    const m0 = { g: EC.api.renderer.info.memory.geometries, t: EC.api.renderer.info.memory.textures };
    for (let i = 0; i < 5; i++) EC.rebuild();
    EC.api.render();
    const m1 = { g: EC.api.renderer.info.memory.geometries, t: EC.api.renderer.info.memory.textures };
    let cables = 0;
    let leds = 0;
    EC.api.scene.traverse((o) => { if (o.isMesh && o.userData.kind === 'cable') cables++; if (o.isMesh && o.userData.kind === 'boardLed') leds++; });
    return { m0, m1, cables, leds, n: EC.state.layout.cables.length, boards: EC.state.layout.boards.length };
  });
  if (leak.m0.g !== leak.m1.g || leak.m0.t !== leak.m1.t) problems.push('rebuild with cables leaks GPU memory: ' + JSON.stringify([leak.m0, leak.m1]));
  if (leak.cables !== leak.n || leak.leds !== leak.boards) problems.push('cable / LED meshes do not match the layout: ' + JSON.stringify(leak));
  console.log('cables: ' + leak.n + ' cables, ' + leak.leds + ' LEDs, memory ' + JSON.stringify(leak.m1) + ' stable over 5 rebuilds');

  // ---- click on the cable main-2 -> A selects it; Delete removes it ----
  const a0 = await page.evaluate((a) => window.EC.state.layout.boards.find((x) => x.id === a), ids.a);
  const mid = await screenOf((66 + a0.x) / 2, (19.2 + a0.z) / 2, 0.05);
  await page.mouse.click(mid.x + 2, mid.y + 1); // a couple of pixels off the line
  s = await look();
  if (!s.selection || s.selection.type !== 'cable' || s.selection.id !== c1.id) problems.push('click on the cable did not select it: ' + JSON.stringify(s.selection));
  const hl = await page.evaluate(() => {
    const o = window.EC.api.scene.getObjectByName('cableHighlight');
    return o ? { visible: o.visible && o.parent.visible, grey: Math.abs(o.material.color.r - o.material.color.g) < 1e-6 && Math.abs(o.material.color.g - o.material.color.b) < 1e-6, kind: o.userData.kind } : null;
  });
  if (!hl || !hl.visible || !hl.grey || hl.kind === 'cable') problems.push('selected cable highlight missing or not neutral: ' + JSON.stringify(hl));
  // Typing in an input never deletes the cable.
  await page.evaluate(() => { const i = document.createElement('input'); i.id = '__tmpinput'; document.body.appendChild(i); i.focus(); });
  await page.keyboard.press('Backspace');
  await page.evaluate(() => document.getElementById('__tmpinput').remove());
  if ((await look()).layoutCables.length !== 2) problems.push('Backspace in an input deleted the cable');
  await page.keyboard.press('Delete');
  s = await look();
  if (s.layoutCables.some((c) => c.id === c1.id)) problems.push('Delete did not remove the selected cable');
  if (!ledOff(s, ids.a) || !ledOff(s, ids.b)) problems.push('A and B LEDs still lit after removing main-2 -> A: ' + JSON.stringify([s.leds[ids.a], s.leds[ids.b]]));
  const dead = c2 && s.cables[c2.id];
  if (!dead || !isDarkBrown(dead.color) || isYellow(dead.emissive)) problems.push('cable A -> B is not dark after its feed was removed: ' + JSON.stringify(dead));
  if (!s.warnings.includes('Quadretto non alimentato: ' + ids.b)) problems.push('B not listed as unpowered after the removal');
  if (s.selection !== null) problems.push('selection not cleared after deleting the cable');

  // "Elimina cavo" button does the same (touch).
  await page.evaluate((id) => window.EC.editor.selectCable(id), c2 && c2.id);
  await page.click('#delete-cable');
  s = await look();
  if (s.layoutCables.length !== 0) problems.push('"Elimina cavo" did not remove the selected cable');
  if (await page.evaluate(() => !document.getElementById('delete-cable').disabled)) problems.push('"Elimina cavo" enabled with no cable selected');

  // ---- programmatic API, board delete, save/load round trip ----
  const api = await page.evaluate((b) => {
    const EC = window.EC;
    const out = {};
    out.id1 = EC.editor.addCable('main-2', b.a);
    out.id2 = EC.editor.addCable(b.a, b.b);
    out.self = EC.editor.addCable(b.c, b.c);
    out.chain = EC.power.compute().powered.includes(b.b);
    out.badRemove = EC.editor.removeCable('nope');
    const back = EC.parseLayout(EC.serialize(EC.state.layout));
    out.roundTrip = back.ok && JSON.stringify(back.layout.cables) === JSON.stringify(EC.state.layout.cables);
    out.deleted = EC.editor.deleteBoard(b.a);
    out.after = EC.state.layout.cables.length;
    out.bOff = !EC.power.compute().powered.includes(b.b);
    out.re = EC.editor.addCable('main-2', b.b);
    out.removed = EC.editor.removeCable(out.re);
    out.re2 = EC.editor.addCable('main-2', b.b);
    out.re3 = EC.editor.addCable(b.b, b.c);
    return out;
  }, ids);
  if (typeof api.id1 !== 'string' || typeof api.id2 !== 'string' || api.self !== null || !api.chain || api.badRemove !== false) problems.push('EC.editor.addCable / removeCable: ' + JSON.stringify(api));
  if (!api.roundTrip) problems.push('serialize / parseLayout does not keep the cables');
  if (!api.deleted || api.after !== 0 || !api.bOff) problems.push('deleting board A did not remove its cables / switch B off: ' + JSON.stringify(api));
  if (api.removed !== true) problems.push('removeCable(id) did not return true');
  await page.waitForTimeout(700); // autosave
  const saved = await page.evaluate(() => { const t = localStorage.getItem(window.EC.files.AUTOSAVE_KEY); return t ? JSON.parse(t).cables : null; });
  if (!saved || saved.length !== 2) problems.push('autosave does not hold the cables: ' + JSON.stringify(saved));

  // Walk view looking at main-2 and the live cable main-2 -> B on the floor.
  await page.evaluate(() => {
    const EC = window.EC;
    EC.setMode('walk');
    const cam = EC.api.camera;
    cam.position.set(61, 1.7, 13.6);
    cam.lookAt(64.4, 0.5, 17.8); // main-2 with its lit LED and the live cable leaving it
    EC.api.render();
  });
  s = await look();
  if (await vis('#cables-panel')) problems.push('cables panel visible in walk mode');
  await page.screenshot({ path: cablesWalkPath });
  console.log('cables walk view: ' + cablesWalkPath);

  // Clean up for the next checks.
  await page.evaluate(() => {
    const EC = window.EC;
    EC.setMode('top');
    EC.editor.setCablesActive(false);
    EC.files.reset(true);
  });
  for (const p of problems) fail(p);
}

// Final screenshots: a blocked exit and a narrow passage, top and walk view.
async function finalScreenshots(page) {
  const ok = await page.evaluate(() => typeof window.EC.refreshWarnings === 'function');
  if (!ok) return;
  await page.evaluate(() => {
    const EC = window.EC;
    EC.files.reset(true);
    EC.editor.moveWall('s1-w1', -3, -6.7); // across exit-left-1
    EC.editor.moveWall('s9-w4', -2.5, 0); // s9 left wall (x 60.2) to 0.40 m from s8 (x 57.3)
    EC.setMode('top');
    EC.refreshWarnings();
  });
  await page.click('#toolbar [data-mode="top"]'); // fitted view
  const lines = await page.evaluate(() => Array.from(document.querySelectorAll('#warnings-list li')).map((li) => li.textContent));
  if (JSON.stringify(lines) !== JSON.stringify(['Uscita bloccata: uscita sinistra in alto', 'Passaggio < 1,2 m: 0,40 m tra s8 e s9'])) fail('final screenshot warnings: ' + JSON.stringify(lines));
  await page.screenshot({ path: finalTopPath });
  console.log('final top view (warnings): ' + finalTopPath);
  await page.evaluate(() => {
    const EC = window.EC;
    EC.setMode('walk');
    const cam = EC.api.camera;
    cam.position.set(64, 1.7, 3);
    cam.lookAt(57.5, 1.6, 9.75); // towards the s8/s9 narrow passage
    EC.api.render();
  });
  await page.screenshot({ path: finalWalkPath });
  console.log('final walk view (warnings): ' + finalWalkPath);
}

async function main() {
  if (!fs.existsSync(indexPath)) {
    fail('index.html not found at ' + indexPath);
    return;
  }
  fs.mkdirSync(outDir, { recursive: true });

  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    // Count requestAnimationFrame calls to prove mode switches do not leak loops.
    await page.addInitScript(() => {
      window.__raf = 0;
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) => { window.__raf++; return raf(cb); };
    });

    await page.goto(pathToFileURL(indexPath).href);
    await page.waitForFunction(() => window.EC && window.EC.ready === true, null, { timeout: 15000 });
    // The on-page title says the measurements are provisional (spec anti-goal).
    const title = await page.evaluate(() => document.getElementById('title').textContent);
    if (title !== 'Espocentro - Padiglione A (70 × 19,5 m, misure provvisorie)') fail('on-page title: ' + JSON.stringify(title));
    // Run the scene checks in top view: the fitted overhead camera sees every
    // stand panel, rod and lantern, so the rebuild GPU-leak check counts them
    // all. EC.api.camera stays the walk camera in any mode.
    await page.evaluate(() => window.EC.setMode('top'));

    const report = await page.evaluate(() => {
      const EC = window.EC;
      const C = EC.CONFIG;
      const api = EC.api;
      const out = { problems: [] };
      if (!api) { out.problems.push('EC.api missing'); return out; }
      for (const k of ['scene', 'camera', 'renderer', 'root', 'render']) {
        if (!api[k]) out.problems.push('EC.api.' + k + ' missing');
      }
      for (const k of ['hall', 'stands', 'rods', 'boards']) {
        if (!api.root || !api.root[k]) out.problems.push('EC.api.root.' + k + ' missing');
      }
      if (typeof api.render !== 'function') out.problems.push('EC.api.render is not a function');
      if (out.problems.length) return out;

      api.scene.updateMatrixWorld(true);
      const walls = [];
      api.root.hall.traverse((o) => { if (o.isMesh && o.userData.kind === 'wall') walls.push(o); });
      if (walls.length === 0) out.problems.push('no meshes tagged userData.kind === "wall"');

      // Cast a horizontal ray at 1.2 m from inside the hall towards the wall
      // containing the exit; returns true if a wall mesh blocks it.
      const ray = new THREE.Raycaster();
      function wallHit(x, side) {
        const zIn = side === 'left' ? 1 : C.hall.width - 1;
        const dir = side === 'left' ? -1 : 1;
        ray.set(new THREE.Vector3(x, 1.2, zIn), new THREE.Vector3(0, 0, dir));
        ray.far = 3;
        return ray.intersectObjects(walls, false).length > 0;
      }
      for (const e of C.exits) {
        const half = e.width / 2;
        if (wallHit(e.x, e.side)) out.problems.push(e.id + ': wall blocks the exit centre');
        if (wallHit(e.x - half + 0.1, e.side) || wallHit(e.x + half - 0.1, e.side)) out.problems.push(e.id + ': opening narrower than ' + e.width);
        if (!wallHit(e.x - half - 0.1, e.side) || !wallHit(e.x + half + 0.1, e.side)) out.problems.push(e.id + ': opening wider than ' + e.width);
      }
      // A solid stretch of each long wall must still be there.
      if (!wallHit(35, 'left') || !wallHit(35, 'right')) out.problems.push('long walls missing at x=35');
      // The WC doors are drawn on a solid wall: no opening at any WC x.
      for (const w of C.wcs) {
        for (const dx of [-0.4, 0, 0.4]) {
          if (!wallHit(w.x + dx, 'right')) out.problems.push(w.id + ': the wall is open at x=' + (w.x + dx));
        }
        if (C.exits.some((e) => e.side === 'right' && Math.abs(e.x - w.x) < e.width / 2 + 0.5)) out.problems.push(w.id + ' is listed as an exit');
      }

      const tagged = (kind) => {
        const list = [];
        api.root.hall.traverse((o) => { if (o.userData.kind === kind) list.push(o); });
        return list;
      };
      const signs = tagged('exitSign');
      if (signs.length !== C.exits.length) out.problems.push('expected ' + C.exits.length + ' exit signs, got ' + signs.length);
      // WCs: no block any more, a closed door in the z = 19.5 wall instead.
      if (tagged('wc').length) out.problems.push('WC blocks still drawn: ' + tagged('wc').length);
      const doors = tagged('wcDoor');
      if (doors.length !== C.wcs.length) out.problems.push('expected ' + C.wcs.length + ' WC door meshes, got ' + doors.length);
      for (const w of C.wcs) {
        const d = doors.find((o) => o.userData.wcId === w.id);
        if (!d || !d.isMesh) { out.problems.push('no WC door mesh for ' + w.id); continue; }
        const p = d.getWorldPosition(new THREE.Vector3());
        if (Math.abs(p.x - w.x) > 1e-6) out.problems.push(w.id + ' door not at x=' + w.x + ': ' + p.x);
        if (!(p.z > C.hall.width - 0.1 && p.z < C.hall.width)) out.problems.push(w.id + ' door not on the inner face of the z=19.5 wall: z=' + p.z);
        const gp = d.geometry.parameters;
        if (Math.abs(gp.width - C.wcDoor.w) > 1e-6 || Math.abs(gp.height - C.wcDoor.h) > 1e-6) out.problems.push(w.id + ' door is not ' + C.wcDoor.w + ' x ' + C.wcDoor.h);
        if (Math.abs(p.y - C.wcDoor.h / 2) > 1e-6) out.problems.push(w.id + ' door does not stand on the floor');
        const front = new THREE.Vector3(0, 0, 1).transformDirection(d.matrixWorld);
        if (front.z > -0.99) out.problems.push(w.id + ' lettered face does not face the hall: ' + JSON.stringify(front));
        const mats = Array.isArray(d.material) ? d.material : [d.material];
        const lettered = mats.find((m) => m.map && m.map.userData && m.map.userData.text === 'WC');
        if (!lettered) { out.problems.push(w.id + ' door has no WC text texture'); continue; }
        if (mats.indexOf(lettered) !== 4) out.problems.push(w.id + ' WC texture is not on the +z (hall) face');
        const img = lettered.map.image;
        if (!(img instanceof HTMLCanvasElement)) { out.problems.push(w.id + ' WC texture is not a canvas'); continue; }
        const px = img.getContext('2d').getImageData(0, 0, img.width, img.height).data;
        let light = 0;
        for (let i = 0; i < px.length; i += 4) if (px[i] > 220) light++;
        const frac = light / (px.length / 4);
        if (!(frac > 0.005 && frac < 0.2)) out.problems.push(w.id + ' WC lettering not drawn (light pixel fraction ' + frac.toFixed(4) + ')');
        // Seen from inside the hall, the first thing hit at the WC x is the lettered face.
        ray.set(new THREE.Vector3(w.x, 1.5, C.hall.width - 3), new THREE.Vector3(0, 0, 1));
        ray.far = 5;
        const hits = ray.intersectObjects(api.root.hall.children, true);
        if (!hits.length || hits[0].object !== d || hits[0].face.materialIndex !== 4) out.problems.push(w.id + ' lettered door face not the first thing seen from the hall: ' + (hits[0] ? hits[0].object.userData.kind + '/' + (hits[0].face && hits[0].face.materialIndex) : 'nothing'));
      }
      const bars = tagged('bar');
      if (bars.length !== 1) out.problems.push('expected 1 bar block, got ' + bars.length);
      else if (Math.abs(bars[0].position.x - C.bar.x) > 1e-6 || Math.abs(bars[0].position.z - C.bar.z) > 1e-6) out.problems.push('bar block not at CONFIG.bar');

      // ---- stands, rods, lanterns (Task 5) ----
      const st = EC.state;
      if (!st || !st.layout) { out.problems.push('EC.state.layout missing'); return out; }
      if (st.layout.walls.length !== 36) out.problems.push('EC.state.layout.walls.length ' + st.layout.walls.length + ' != 36');
      if (typeof st.snapOn !== 'boolean') out.problems.push('EC.state.snapOn is not a boolean');
      if (st.selection !== null) out.problems.push('EC.state.selection is not null');
      if (typeof EC.rebuild !== 'function') { out.problems.push('EC.rebuild is not a function'); return out; }

      function countStands() {
        const standWalls = [];
        const rods = [];
        const lanterns = [];
        api.root.stands.traverse((o) => {
          if (o.isMesh && o.userData.kind === 'standWall') standWalls.push(o);
          if (o.userData.kind === 'lantern') lanterns.push(o);
        });
        api.root.rods.traverse((o) => { if (o.isMesh && o.userData.kind === 'rod') rods.push(o); });
        return { standWalls, rods, lanterns };
      }
      function checkStands(tag) {
        const c = countStands();
        if (c.standWalls.length !== 36) out.problems.push(tag + ': expected 36 stand wall meshes, got ' + c.standWalls.length);
        const ids = new Set(c.standWalls.map((m) => m.userData.wallId));
        const want = new Set(st.layout.walls.map((w) => w.id));
        if (ids.size !== c.standWalls.length || ids.size !== want.size || [...want].some((id) => !ids.has(id))) out.problems.push(tag + ': stand wall wallIds do not match layout wall ids');
        for (const m of c.standWalls) {
          const p = m.geometry.parameters;
          if (!p || Math.abs(p.height - C.wallHeight) > 1e-6 || p.depth > 0.06 || p.depth < 0.04) { out.problems.push(tag + ': wall ' + m.userData.wallId + ' is not a 2.5 m x ~0.05 m panel'); break; }
        }
        if (c.rods.length !== 8) out.problems.push(tag + ': expected 8 rod meshes, got ' + c.rods.length);
        for (const r of c.rods) {
          // Rods sit ON the wall tops: centre lifted by the radius (~0.03 m).
          const rr = r.geometry.parameters.radiusTop;
          if (!(rr >= 0.025 && rr <= 0.04)) { out.problems.push(tag + ': rod radius ' + rr + ' not about 0.03'); break; }
          if (Math.abs(r.position.y - rr - C.wallHeight) > 1e-6) { out.problems.push(tag + ': rod at y=' + r.position.y + ' does not sit on the wall top'); break; }
        }
        const lit = new Set(c.lanterns.map((o) => o.userData.standId));
        for (const w of st.layout.walls) {
          if (!lit.has(w.standId)) { out.problems.push(tag + ': stand ' + w.standId + ' has no lantern'); break; }
        }
        return c;
      }
      const first = checkStands('initial');
      out.standWalls = first.standWalls.length;
      out.rods = first.rods.length;
      out.lanterns = first.lanterns.length;

      // rebuild() must recreate the groups and dispose old GPU resources.
      api.render();
      const mem0 = { g: api.renderer.info.memory.geometries, t: api.renderer.info.memory.textures };
      const oldWall = first.standWalls[0];
      for (let i = 0; i < 5; i++) EC.rebuild();
      api.render();
      const mem1 = { g: api.renderer.info.memory.geometries, t: api.renderer.info.memory.textures };
      if (mem1.g !== mem0.g || mem1.t !== mem0.t) out.problems.push('rebuild leaks GPU memory: ' + JSON.stringify(mem0) + ' -> ' + JSON.stringify(mem1));
      const again = checkStands('after rebuild x5');
      if (again.standWalls.includes(oldWall)) out.problems.push('rebuild did not recreate wall meshes');
      out.memory = mem1;

      const cam = api.camera.position;
      if (Math.abs(cam.y - 1.7) > 1e-6) out.problems.push('camera eye height ' + cam.y + ' != 1.7');
      out.camera = { x: cam.x, y: cam.y, z: cam.z };
      out.walls = walls.length;
      return out;
    });

    for (const p of report.problems) fail(p);
    await page.screenshot({ path: shotPath });

    // Top-down overview (ceiling hidden) to eyeball proportions, exits, WCs.
    if (!report.problems.length) {
      // The overview and stands shots move EC.api.camera: render it (walk mode).
      await page.evaluate(() => window.EC.setMode('walk'));
      await page.evaluate(() => {
        const api = window.EC.api;
        const C = window.EC.CONFIG;
        const hidden = [];
        api.root.hall.traverse((o) => {
          if (['ceiling', 'beam', 'lightStrip'].includes(o.userData.kind) && o.visible) { o.visible = false; hidden.push(o); }
        });
        const cam = api.camera;
        const saved = { p: cam.position.clone(), q: cam.quaternion.clone() };
        cam.position.set(C.hall.length / 2, 48, C.hall.width / 2);
        cam.up.set(0, 0, -1); // image: X runs left->right, the z=0 wall is at the top
        cam.lookAt(C.hall.length / 2, 0, C.hall.width / 2);
        api.render();
        window.__restoreView = () => {
          hidden.forEach((o) => { o.visible = true; });
          cam.up.set(0, 1, 0);
          cam.position.copy(saved.p);
          cam.quaternion.copy(saved.q);
          api.render();
        };
      });
      await page.screenshot({ path: overviewPath });
      await page.evaluate(() => window.__restoreView());
      console.log('overview: ' + overviewPath);

      // Low oblique view from the z=0 side, just above the wall tops, looking
      // down the row so the rods bridging the aisles (z = 6.7) stand out.
      await page.evaluate(() => {
        const api = window.EC.api;
        const hidden = [];
        api.root.hall.traverse((o) => {
          if (['ceiling', 'beam', 'lightStrip'].includes(o.userData.kind) && o.visible) { o.visible = false; hidden.push(o); }
        });
        const cam = api.camera;
        const saved = { p: cam.position.clone(), q: cam.quaternion.clone() };
        cam.position.set(9, 5.5, 1.2);
        cam.lookAt(22, 1.5, 8.5);
        api.render();
        window.__restoreView = () => {
          hidden.forEach((o) => { o.visible = true; });
          cam.position.copy(saved.p);
          cam.quaternion.copy(saved.q);
          api.render();
        };
      });
      await page.screenshot({ path: standsPath });
      await page.evaluate(() => window.__restoreView());
      console.log('stands view: ' + standsPath);
      await checkNavigation(page);
      await checkEditor(page);
      await checkWallDragRulings(page);
      await checkWallJoints(page);
      await checkBoards(page);
      await checkCables(page);
      await checkWarningsAndFiles(page);
      await checkGrayscaleAndWcDoors(page);
      await finalScreenshots(page);
      await checkStorageContexts(browser);
      await checkPhoneJoints(browser);
      await checkPhoneHandles(browser);
      await checkLegacyJoints(browser);
      await checkPhoneCables(browser);
    }
    console.log('scene: walls=' + report.walls + ' standWalls=' + report.standWalls + ' rods=' + report.rods +
      ' lanterns=' + report.lanterns + ' memory=' + JSON.stringify(report.memory) + ' camera=' + JSON.stringify(report.camera));
    console.log('screenshot: ' + shotPath);
  } finally {
    // Report page/console errors even when an earlier step threw (e.g. a
    // waitForFunction timeout), so the real cause is always visible.
    for (const e of errors) fail(e);
    await browser.close();
  }
  if (!process.exitCode) console.log('SMOKE OK');
}

main().catch((e) => fail(e && e.stack ? e.stack : String(e)));

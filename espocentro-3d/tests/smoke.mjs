// Browser smoke test for the Padiglione A scene.
//
// Opens index.html over file://, waits for window.EC.ready === true, fails on
// any console error or page error, checks the scene contract (EC.api, exit
// openings of exit.width in the walls, WC and bar blocks), the stand contract
// (EC.state, 36 stand wall panels, 8 rods, lanterns per stand, leak-free
// EC.rebuild()), the navigation contract (EC.setMode walk/top, toolbar state,
// ceiling hidden from above, drag pan, wheel and touch-pinch zoom, no leaked
// requestAnimationFrame loops), the wall editor (EC.editor API, "Pareti"
// tool, real mouse drags of a wall body / endpoint / rotate handle that must
// not pan the view, R, Canc, "Aggiungi parete", Snap) and saves screenshots to SMOKE_OUT_DIR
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

      const tagged = (kind) => {
        const list = [];
        api.root.hall.traverse((o) => { if (o.userData.kind === kind) list.push(o); });
        return list;
      };
      const signs = tagged('exitSign');
      if (signs.length !== C.exits.length) out.problems.push('expected ' + C.exits.length + ' exit signs, got ' + signs.length);
      const wcs = tagged('wc');
      if (wcs.length !== C.wcs.length) out.problems.push('expected ' + C.wcs.length + ' WC blocks, got ' + wcs.length);
      for (const w of C.wcs) {
        if (!wcs.some((o) => Math.abs(o.position.x - w.x) < 1e-6 && Math.abs(o.position.z - w.z) < 1e-6)) out.problems.push('no WC block at ' + w.x + ',' + w.z);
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

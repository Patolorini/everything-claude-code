// Browser smoke test for the Padiglione A scene.
//
// Opens index.html over file://, waits for window.EC.ready === true, fails on
// any console error or page error, checks the scene contract (EC.api, exit
// openings of exit.width in the walls, WC and bar blocks), the stand contract
// (EC.state, 36 stand wall panels, 8 rods, lanterns per stand, leak-free
// EC.rebuild()), the navigation contract (EC.setMode walk/top, toolbar state,
// ceiling hidden from above, drag pan, wheel and touch-pinch zoom, no leaked
// requestAnimationFrame loops) and saves screenshots to SMOKE_OUT_DIR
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
          if (Math.abs(r.position.y - 2.5) > 1e-6) { out.problems.push(tag + ': rod at y=' + r.position.y + ' != 2.5'); break; }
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

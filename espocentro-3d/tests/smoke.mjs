// Browser smoke test for the Padiglione A scene.
//
// Opens index.html over file://, waits for window.EC.ready === true, fails on
// any console error or page error, checks the scene contract (EC.api, exit
// openings of exit.width in the walls, WC and bar blocks) and saves a
// screenshot to the scratchpad directory (SMOKE_OUT_DIR overrides it).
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
const DEFAULT_OUT = '/tmp/claude-0/-home-user-everything-claude-code/c39c0118-6b23-5704-a7e5-cb40a6cfc6e1/scratchpad';
const outDir = process.env.SMOKE_OUT_DIR || (fs.existsSync(path.dirname(DEFAULT_OUT)) ? DEFAULT_OUT : os.tmpdir());
const shotPath = path.join(outDir, 'espocentro-smoke.png');
const overviewPath = path.join(outDir, 'espocentro-smoke-overview.png');

function fail(msg) {
  console.error('SMOKE FAIL: ' + msg);
  process.exitCode = 1;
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

    await page.goto(pathToFileURL(indexPath).href);
    await page.waitForFunction(() => window.EC && window.EC.ready === true, null, { timeout: 15000 });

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
    }
    console.log('scene: walls=' + report.walls + ' camera=' + JSON.stringify(report.camera));
    console.log('screenshot: ' + shotPath);
  } finally {
    await browser.close();
  }
  for (const e of errors) fail(e);
  if (!process.exitCode) console.log('SMOKE OK');
}

main().catch((e) => fail(e && e.stack ? e.stack : String(e)));

'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');

const CONFIG_PATH = path.join(__dirname, '../js/config.js');
const EC = require(CONFIG_PATH);
const { CONFIG } = EC;

const EPS = 1e-9;
const isSnapped = (v) => Math.abs(v * 10 - Math.round(v * 10)) < 1e-6;

function standBoxes(layout) {
  const boxes = {};
  for (const w of layout.walls) {
    const b = boxes[w.standId] || (boxes[w.standId] = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity });
    b.x0 = Math.min(b.x0, w.x1, w.x2);
    b.x1 = Math.max(b.x1, w.x1, w.x2);
    b.z0 = Math.min(b.z0, w.z1, w.z2);
    b.z1 = Math.max(b.z1, w.z1, w.z2);
  }
  return boxes;
}

test('CONFIG.hall is 70 x 19.5 x 6.5', () => {
  assert.deepEqual(CONFIG.hall, { length: 70, width: 19.5, height: 6.5 });
});

test('CONFIG scalar constants', () => {
  assert.equal(CONFIG.wallHeight, 2.5);
  assert.equal(CONFIG.snap, 0.1);
  assert.equal(CONFIG.minGap, 1.2);
  assert.deepEqual(CONFIG.boardSize, { w: 0.6, d: 0.3, h: 1.2 });
});

test('exactly 3 exits: two on z=0 near the corners, one on z=19.5 near the bar', () => {
  assert.equal(CONFIG.exits.length, 3);
  const z0 = CONFIG.exits.filter((e) => e.z === 0);
  const zTop = CONFIG.exits.filter((e) => e.z === 19.5);
  assert.equal(z0.length, 2);
  assert.equal(zTop.length, 1);
  const xs = z0.map((e) => e.x).sort((a, b) => a - b);
  assert.ok(Math.abs(xs[0] - 4) <= 1);
  assert.ok(Math.abs(xs[1] - 66) <= 1);
  assert.ok(Math.abs(zTop[0].x - 57) <= 1);
  assert.ok(Math.abs(zTop[0].x - CONFIG.bar.x) <= 3);
  for (const e of CONFIG.exits) {
    assert.equal(e.width, 3);
    assert.equal(typeof e.id, 'string');
    assert.equal(typeof e.side, 'string');
  }
  assert.equal(new Set(CONFIG.exits.map((e) => e.id)).size, 3);
});

test('bar sits at x=60 on the z=19.5 side, clear of the bar exit opening', () => {
  assert.deepEqual(CONFIG.bar, { x: 60, z: 18.5, w: 3, d: 1 });
  const barExit = CONFIG.exits.find((e) => e.z === 19.5);
  assert.ok(CONFIG.bar.x - barExit.x >= barExit.width / 2 + 1, 'bar stands in front of the bar exit');
});

test('two WCs on the z=19.5 side at x about 2 and 68, each with a main board nearby', () => {
  assert.equal(CONFIG.wcs.length, 2);
  const xs = CONFIG.wcs.map((w) => w.x).sort((a, b) => a - b);
  assert.ok(Math.abs(xs[0] - 2) <= 1);
  assert.ok(Math.abs(xs[1] - 68) <= 1);
  for (const wc of CONFIG.wcs) {
    // The WC door is always in the z = hall.width wall (scene.js wcDoorRect).
    const near = CONFIG.mainBoards.some((b) => Math.hypot(b.x - wc.x, b.z - CONFIG.hall.width) <= 4);
    assert.ok(near, `no main board near WC ${wc.id}`);
  }
});

test('bar footprint lives in CONFIG (3 x 1) and stays inside the hall', () => {
  const b = CONFIG.bar;
  assert.ok(b.x - b.w / 2 >= 0 && b.x + b.w / 2 <= CONFIG.hall.length, 'x span inside the hall');
  assert.ok(b.z - b.d / 2 >= 0 && b.z + b.d / 2 <= CONFIG.hall.width, 'z span inside the hall');
  assert.equal(CONFIG.bar.w, 3);
  assert.equal(CONFIG.bar.d, 1);
});

test('WCs are doors in the z=19.5 wall: id and x only (no dead z), size in CONFIG.wcDoor', () => {
  assert.deepEqual(CONFIG.wcs, [
    { id: 'wc-1', x: 2 },
    { id: 'wc-2', x: 68 }
  ]);
  assert.deepEqual(CONFIG.wcDoor, { w: 0.9, h: 2.1 });
  for (const wc of CONFIG.wcs) {
    assert.ok(wc.x - CONFIG.wcDoor.w / 2 >= 0 && wc.x + CONFIG.wcDoor.w / 2 <= CONFIG.hall.length, 'door inside the wall span');
  }
});

test('main boards have kind main, standId null, boardSize dims and avoid the bar exit', () => {
  assert.equal(CONFIG.mainBoards.length, 2);
  const barExit = CONFIG.exits.find((e) => e.z === 19.5);
  for (const b of CONFIG.mainBoards) {
    assert.equal(b.kind, 'main');
    assert.equal(b.standId, null);
    assert.equal(b.w, CONFIG.boardSize.w);
    assert.equal(b.d, CONFIG.boardSize.d);
    assert.equal(b.h, CONFIG.boardSize.h);
    assert.equal(typeof b.rot, 'number');
    const overlapsExit = b.x + b.w / 2 > barExit.x - barExit.width / 2 && b.x - b.w / 2 < barExit.x + barExit.width / 2;
    assert.ok(!overlapsExit, `main board ${b.id} blocks the bar exit`);
  }
});

test('initialLayout() has shape {version:1, walls, boards} only', () => {
  const layout = EC.initialLayout();
  assert.deepEqual(Object.keys(layout).sort(), ['boards', 'version', 'walls']);
  assert.equal(layout.version, 1);
});

test('initialLayout() has 9 distinct standIds s1..s9 and 36 walls', () => {
  const layout = EC.initialLayout();
  assert.equal(layout.walls.length, 36);
  const ids = [...new Set(layout.walls.map((w) => w.standId))].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
  assert.deepEqual(ids, ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9']);
  for (const id of ids) assert.equal(layout.walls.filter((w) => w.standId === id).length, 4);
  assert.equal(new Set(layout.walls.map((w) => w.id)).size, 36);
});

test('every wall endpoint is inside the hall and no wall has length 0', () => {
  const { length, width } = CONFIG.hall;
  for (const w of EC.initialLayout().walls) {
    for (const [x, z] of [[w.x1, w.z1], [w.x2, w.z2]]) {
      assert.ok(x >= 0 && x <= length, `wall ${w.id} x=${x} outside hall`);
      assert.ok(z >= 0 && z <= width, `wall ${w.id} z=${z} outside hall`);
    }
    assert.ok(Math.hypot(w.x2 - w.x1, w.z2 - w.z1) > EPS, `wall ${w.id} has zero length`);
  }
});

test('every wall coordinate lies on the snap grid', () => {
  for (const w of EC.initialLayout().walls) {
    for (const v of [w.x1, w.z1, w.x2, w.z2]) assert.ok(isSnapped(v), `wall ${w.id} coord ${v} not on 0.1 grid`);
  }
});

test('stands are about 3.9 x 6.1, centred on z=9.75, pitch about 6.85, gaps >= minGap', () => {
  const boxes = standBoxes(EC.initialLayout());
  const list = Object.keys(boxes).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))).map((k) => boxes[k]);
  for (const b of list) {
    assert.ok(Math.abs(b.x1 - b.x0 - 3.9) <= 0.2);
    assert.ok(Math.abs(b.z1 - b.z0 - 6.1) <= 0.2);
    assert.ok(Math.abs((b.z0 + b.z1) / 2 - 9.75) <= 0.1);
  }
  for (let i = 1; i < list.length; i++) {
    const pitch = list[i].x0 - list[i - 1].x0;
    assert.ok(Math.abs(pitch - 6.85) <= 0.15, `pitch ${pitch}`);
    assert.ok(list[i].x0 - list[i - 1].x1 >= CONFIG.minGap - EPS);
  }
  assert.ok(list[0].x0 >= CONFIG.minGap);
  assert.ok(CONFIG.hall.length - list[list.length - 1].x1 >= CONFIG.minGap);
});

test('initialLayout() includes exactly the two main boards', () => {
  const layout = EC.initialLayout();
  const mains = layout.boards.filter((b) => b.kind === 'main');
  assert.equal(mains.length, 2);
  assert.equal(layout.boards.length, 2);
  assert.deepEqual(mains, CONFIG.mainBoards);
});

test('initialLayout() returns fresh objects: mutation does not leak into CONFIG or later calls', () => {
  const a = EC.initialLayout();
  const origX = CONFIG.mainBoards[0].x;
  const origWall = { ...EC.initialLayout().walls[0] };
  a.boards[0].x = 999;
  a.walls[0].x1 = 999;
  a.walls.push({ id: 'extra' });
  assert.equal(CONFIG.mainBoards[0].x, origX);
  const b = EC.initialLayout();
  assert.equal(b.boards[0].x, origX);
  assert.deepEqual(b.walls[0], origWall);
  assert.equal(b.walls.length, 36);
});

test('browser branch: merges into an existing window.EC without clobbering, and loads twice', () => {
  const src = fs.readFileSync(CONFIG_PATH, 'utf8');
  const ctx = vm.createContext({ window: { EC: { prior: 1 } } });
  vm.runInContext(src, ctx);
  vm.runInContext(src, ctx);
  assert.equal(ctx.window.EC.prior, 1);
  assert.equal(ctx.window.EC.CONFIG.hall.length, 70);
  assert.equal(typeof ctx.window.EC.initialLayout, 'function');
});

test('every exit has an Italian label describing its position in the plan', () => {
  const labels = Object.fromEntries(CONFIG.exits.map((e) => [e.id, e.label]));
  assert.deepEqual(labels, {
    'exit-left-1': 'uscita sinistra in alto',
    'exit-left-2': 'uscita sinistra in basso',
    'exit-bar': 'uscita destra vicino al bar'
  });
});

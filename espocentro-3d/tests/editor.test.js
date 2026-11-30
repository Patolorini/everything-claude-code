'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { editorCore: core } = require(path.join(__dirname, '../js/editor.js'));
const { CONFIG, initialLayout } = require(path.join(__dirname, '../js/config.js'));
const { wallLength, isDegenerate } = require(path.join(__dirname, '../js/geometry.js'));
const { parseLayout, serialize } = require(path.join(__dirname, '../js/state.js'));

const HALL = CONFIG.hall;
const SNAP = { snapOn: true };
const FREE = { snapOn: false };
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const find = (layout, id) => layout.walls.find((w) => w.id === id);
const inHall = (w) => [w.x1, w.x2].every((x) => x >= 0 && x <= HALL.length) && [w.z1, w.z2].every((z) => z >= 0 && z <= HALL.width);
const onGrid = (v) => near(v * 10, Math.round(v * 10), 1e-6);
function valid(layout) {
  assert.ok(parseLayout(serialize(layout)).ok, 'layout round-trips through parseLayout');
  for (const w of layout.walls) {
    assert.ok(inHall(w), 'wall outside the hall: ' + JSON.stringify(w));
    assert.ok(!isDegenerate(w), 'degenerate wall: ' + JSON.stringify(w));
  }
}
function frozen() {
  const l = initialLayout();
  return { layout: l, before: JSON.stringify(l) };
}

// ---- move -----------------------------------------------------------------

test('move translates both endpoints, snaps to 0.1 and keeps the length', () => {
  const { layout, before } = frozen();
  const r = core.move(layout, 's1-w1', 1.234, 0.56, SNAP);
  assert.ok(r);
  const w0 = find(layout, 's1-w1');
  const w = find(r.layout, 's1-w1');
  assert.ok(near(w.x1, 7.0, 1e-9) && near(w.z1, 7.3, 1e-9), JSON.stringify(w));
  assert.ok(near(wallLength(w), wallLength(w0), 1e-9));
  assert.equal(JSON.stringify(layout), before, 'input layout not mutated');
  valid(r.layout);
});

test('move without snap uses the raw delta', () => {
  const { layout } = frozen();
  const w = find(core.move(layout, 's1-w1', 0.033, 0, FREE).layout, 's1-w1');
  assert.ok(near(w.x1, 5.833, 1e-9), String(w.x1));
});

test('move by (100, 100) stops the whole wall at the hall corner, length unchanged', () => {
  const { layout } = frozen();
  const r = core.move(layout, 's5-w2', 100, 100, SNAP);
  assert.ok(r);
  const w = find(r.layout, 's5-w2');
  assert.ok(inHall(w), JSON.stringify(w));
  assert.ok(near(Math.max(w.x1, w.x2), HALL.length, 1e-9) && near(Math.max(w.z1, w.z2), HALL.width, 1e-9), JSON.stringify(w));
  assert.ok(near(wallLength(w), wallLength(find(layout, 's5-w2')), 1e-9));
  valid(r.layout);
});

test('move by (-100, -100) stops at the origin corner', () => {
  const { layout } = frozen();
  const w = find(core.move(layout, 's9-w1', -100, -100, SNAP).layout, 's9-w1');
  assert.ok(near(Math.min(w.x1, w.x2), 0) && near(Math.min(w.z1, w.z2), 0), JSON.stringify(w));
});

test('move rejects unknown ids and non-finite deltas', () => {
  const { layout } = frozen();
  assert.equal(core.move(layout, 'nope', 1, 1, SNAP), null);
  assert.equal(core.move(layout, 's1-w1', NaN, 1, SNAP), null);
  assert.equal(core.move(layout, 's1-w1', 1, Infinity, SNAP), null);
});

// ---- stretch --------------------------------------------------------------

test('stretch moves one endpoint, snapped and clamped to the hall', () => {
  const { layout } = frozen();
  const r = core.stretch(layout, 's1-w1', 2, 3.04, -5, SNAP);
  const w = find(r.layout, 's1-w1');
  const w0 = find(layout, 's1-w1');
  assert.ok(near(w.x2, 3) && near(w.z2, 0), JSON.stringify(w));
  assert.equal(w.x1, w0.x1);
  assert.equal(w.z1, w0.z1);
  valid(r.layout);
});

test('stretch onto the other endpoint is rejected and the input is untouched', () => {
  const { layout, before } = frozen();
  const w0 = find(layout, 's1-w1');
  assert.equal(core.stretch(layout, 's1-w1', 2, w0.x1, w0.z1, SNAP), null);
  assert.equal(core.stretch(layout, 's1-w1', 1, w0.x2 + 0.02, w0.z2, FREE), null);
  assert.equal(JSON.stringify(layout), before);
});

test('stretch rejects a bad endpoint index, unknown id and non-finite targets', () => {
  const { layout } = frozen();
  assert.equal(core.stretch(layout, 's1-w1', 3, 1, 1, SNAP), null);
  assert.equal(core.stretch(layout, 'nope', 1, 1, 1, SNAP), null);
  assert.equal(core.stretch(layout, 's1-w1', 1, NaN, 1, SNAP), null);
});

// ---- rotate ---------------------------------------------------------------

test('rotate by 90 degrees turns the wall about its centre', () => {
  const { layout } = frozen();
  const w0 = find(layout, 's1-w1'); // (5.8, 6.7) - (9.7, 6.7)
  const w = find(core.rotate(layout, 's1-w1', 90, SNAP).layout, 's1-w1');
  const cx = (w0.x1 + w0.x2) / 2;
  assert.ok(near((w.x1 + w.x2) / 2, cx, 0.051) && near((w.z1 + w.z2) / 2, w0.z1, 0.051), JSON.stringify(w));
  assert.ok(near(w.x1, w.x2, 0.051), 'vertical after 90 degrees: ' + JSON.stringify(w));
  assert.ok(near(wallLength(w), wallLength(w0), 0.11));
  [w.x1, w.z1, w.x2, w.z2].forEach((v) => assert.ok(onGrid(v), 'snapped: ' + v));
});

test('rotate by 15 degrees changes the direction by about 15 degrees', () => {
  const { layout } = frozen();
  const w = find(core.rotate(layout, 's1-w1', 15, FREE).layout, 's1-w1');
  const deg = Math.atan2(w.z2 - w.z1, w.x2 - w.x1) * 180 / Math.PI;
  assert.ok(near(Math.abs(deg), 15, 1e-6), String(deg));
});

test('rotate near the hall edge clamps the endpoints inside', () => {
  const layout = { version: 1, walls: [{ id: 'a', standId: 's1', x1: 0, z1: 1, x2: 6, z2: 1 }], boards: [] };
  const r = core.rotate(layout, 'a', 90, SNAP);
  assert.ok(r);
  valid(r.layout);
});

test('rotate rejects unknown ids and non-finite angles', () => {
  const { layout } = frozen();
  assert.equal(core.rotate(layout, 'nope', 15, SNAP), null);
  assert.equal(core.rotate(layout, 's1-w1', NaN, SNAP), null);
});

// ---- remove ---------------------------------------------------------------

test('remove deletes exactly one wall', () => {
  const { layout, before } = frozen();
  const r = core.remove(layout, 's3-w2');
  assert.equal(r.layout.walls.length, layout.walls.length - 1);
  assert.equal(find(r.layout, 's3-w2'), undefined);
  assert.equal(core.remove(layout, 'nope'), null);
  assert.equal(JSON.stringify(layout), before);
});

// ---- add ------------------------------------------------------------------

test('add creates a 3 m wall centred on the point for the given stand with a fresh id', () => {
  const { layout } = frozen();
  const r = core.add(layout, 's2', 30.04, 3.03, SNAP);
  assert.equal(r.layout.walls.length, layout.walls.length + 1);
  const w = find(r.layout, r.wallId);
  assert.equal(w.standId, 's2');
  assert.ok(!layout.walls.some((x) => x.id === r.wallId), 'id is new');
  assert.ok(near(wallLength(w), 3, 1e-9));
  assert.ok(near((w.x1 + w.x2) / 2, 30) && near(w.z1, 3), JSON.stringify(w));
  valid(r.layout);
});

test('add without a stand id starts a new stand', () => {
  const { layout } = frozen();
  const r = core.add(layout, null, 35, 2, SNAP);
  const w = find(r.layout, r.wallId);
  assert.equal(w.standId, 's10');
  assert.ok(near(wallLength(w), 3, 1e-9));
});

test('add at the hall corner shifts the wall inside, still 3 m long', () => {
  const { layout } = frozen();
  const r = core.add(layout, 's1', 0, 0, SNAP);
  const w = find(r.layout, r.wallId);
  assert.ok(inHall(w) && near(wallLength(w), 3, 1e-9), JSON.stringify(w));
  const r2 = core.add(layout, 's1', 500, 500, SNAP);
  assert.ok(inHall(find(r2.layout, r2.wallId)));
});

test('add rejects non-finite points', () => {
  const { layout } = frozen();
  assert.equal(core.add(layout, 's1', NaN, 1, SNAP), null);
});

test('repeated adds never reuse an id', () => {
  let layout = initialLayout();
  const ids = new Set(layout.walls.map((w) => w.id));
  for (let i = 0; i < 5; i++) {
    const r = core.add(layout, 's1', 30, 3, SNAP);
    assert.ok(!ids.has(r.wallId));
    ids.add(r.wallId);
    layout = r.layout;
  }
  valid(layout);
});

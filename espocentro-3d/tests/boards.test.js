'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { boardCore: core } = require(path.join(__dirname, '../js/boards.js'));
const { CONFIG, initialLayout } = require(path.join(__dirname, '../js/config.js'));
const { parseLayout, serialize } = require(path.join(__dirname, '../js/state.js'));

const HALL = CONFIG.hall;
const QUARTER = Math.PI / 2;
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const find = (layout, id) => layout.boards.find((b) => b.id === id);
const UNLOCKED = { unlockMain: true };

function extents(b) {
  const c = Math.abs(Math.cos(b.rot));
  const s = Math.abs(Math.sin(b.rot));
  return { x: b.w / 2 * c + b.d / 2 * s, z: b.w / 2 * s + b.d / 2 * c };
}
function frozen() {
  const l = initialLayout();
  return { layout: l, before: JSON.stringify(l) };
}
function valid(layout) {
  assert.ok(parseLayout(serialize(layout)).ok, 'layout round-trips through parseLayout');
  for (const b of layout.boards) {
    const e = extents(b);
    assert.ok(b.x - e.x >= -1e-9 && b.x + e.x <= HALL.length + 1e-9 && b.z - e.z >= -1e-9 && b.z + e.z <= HALL.width + 1e-9, 'board footprint outside the hall: ' + JSON.stringify(b));
  }
}

// ---- add ------------------------------------------------------------------

test('add creates a stand board of CONFIG.boardSize on the given stand, input untouched', () => {
  const { layout, before } = frozen();
  const r = core.add(layout, 's1', 5, 5);
  assert.ok(r);
  assert.equal(JSON.stringify(layout), before);
  assert.equal(r.layout.boards.length, layout.boards.length + 1);
  const b = find(r.layout, r.boardId);
  assert.deepEqual(
    { standId: b.standId, kind: b.kind, x: b.x, z: b.z, rot: b.rot, w: b.w, d: b.d, h: b.h },
    { standId: 's1', kind: 'stand', x: 5, z: 5, rot: 0, w: CONFIG.boardSize.w, d: CONFIG.boardSize.d, h: CONFIG.boardSize.h }
  );
  assert.equal(r.layout.walls, layout.walls, 'walls are shared, not copied');
  valid(r.layout);
});

test('add gives unique string ids across all boards, per stand prefix', () => {
  let { layout } = frozen();
  const ids = new Set(layout.boards.map((b) => b.id));
  for (let i = 0; i < 5; i++) {
    const r = core.add(layout, i % 2 ? 's2' : 's1', 10 + i, 5);
    assert.ok(r);
    assert.equal(typeof r.boardId, 'string');
    assert.ok(!ids.has(r.boardId), 'duplicate id ' + r.boardId);
    ids.add(r.boardId);
    layout = r.layout;
  }
  assert.ok([...ids].some((id) => /^s1-b\d+$/.test(id)));
  assert.ok([...ids].some((id) => /^s2-b\d+$/.test(id)));
  valid(layout);
});

test('add skips ids already taken (even by a foreign-looking board)', () => {
  const { layout } = frozen();
  const l = Object.assign({}, layout, { boards: layout.boards.concat([Object.assign({}, layout.boards[0], { id: 's1-b1', standId: 's1', kind: 'stand' })]) });
  const r = core.add(l, 's1', 5, 5);
  assert.ok(r);
  assert.notEqual(r.boardId, 's1-b1');
  valid(r.layout);
});

test('add clamps the whole footprint into the hall and snaps it (snap on)', () => {
  const { layout } = frozen();
  const r = core.add(layout, 's3', -4, 120);
  const b = find(r.layout, r.boardId);
  assert.equal(b.x, 0.3);
  assert.equal(b.z, 19.35);
  const s = core.add(layout, 's3', 12.34, 4.56, { snapOn: true });
  const sb = find(s.layout, s.boardId);
  assert.ok(near(sb.x, 12.3) && near(sb.z, 4.6), JSON.stringify(sb));
  const f = core.add(layout, 's3', 12.34, 4.56, { snapOn: false });
  const fb = find(f.layout, f.boardId);
  assert.ok(near(fb.x, 12.34) && near(fb.z, 4.56), JSON.stringify(fb));
});

test('add rejects bad stand ids and non-finite coordinates', () => {
  const { layout, before } = frozen();
  assert.equal(core.add(layout, '', 5, 5), null);
  assert.equal(core.add(layout, null, 5, 5), null);
  assert.equal(core.add(layout, 7, 5, 5), null);
  assert.equal(core.add(layout, 's1', NaN, 5), null);
  assert.equal(core.add(layout, 's1', 5, Infinity), null);
  assert.equal(core.add(layout, 's1', '5', 5), null);
  assert.equal(core.add(null, 's1', 5, 5), null);
  assert.equal(JSON.stringify(layout), before);
});

// ---- move -----------------------------------------------------------------

test('move puts a stand board centre at (x, z), its footprint clamped into the hall', () => {
  const { layout } = frozen();
  const a = core.add(layout, 's1', 5, 5);
  const before = JSON.stringify(a.layout);
  const r = core.move(a.layout, a.boardId, -9, 99);
  assert.ok(r);
  assert.equal(JSON.stringify(a.layout), before, 'input untouched');
  const b = find(r.layout, a.boardId);
  assert.equal(b.x, 0.3);
  assert.equal(b.z, 19.35);
  valid(r.layout);
  const r2 = core.move(r.layout, a.boardId, 33.33, 7.77, { snapOn: true });
  const b2 = find(r2.layout, a.boardId);
  assert.ok(near(b2.x, 33.3) && near(b2.z, 7.8), JSON.stringify(b2));
  valid(r2.layout);
});

test('move refuses locked main boards and accepts them when unlocked', () => {
  const { layout, before } = frozen();
  assert.equal(core.move(layout, 'main-1', 10, 10), null);
  assert.equal(core.move(layout, 'main-1', 10, 10, { unlockMain: false }), null);
  assert.equal(JSON.stringify(layout), before);
  const r = core.move(layout, 'main-1', 10, 10, UNLOCKED);
  assert.ok(r);
  const b = find(r.layout, 'main-1');
  assert.equal(b.x, 10);
  assert.equal(b.z, 10);
  assert.equal(b.kind, 'main');
  assert.equal(b.standId, null);
});

test('move rejects unknown ids and non-finite targets', () => {
  const { layout } = frozen();
  const a = core.add(layout, 's1', 5, 5);
  assert.equal(core.move(a.layout, 'nope', 1, 1), null);
  assert.equal(core.move(a.layout, a.boardId, NaN, 1), null);
  assert.equal(core.move(a.layout, a.boardId, 1, -Infinity), null);
});

test('isLocked: only main boards, only while not unlocked', () => {
  const { layout } = frozen();
  const a = core.add(layout, 's1', 5, 5);
  assert.equal(core.isLocked(find(a.layout, 'main-1')), true);
  assert.equal(core.isLocked(find(a.layout, 'main-1'), UNLOCKED), false);
  assert.equal(core.isLocked(find(a.layout, a.boardId)), false);
});

// ---- rotate ---------------------------------------------------------------

test('rotate turns a board by exactly 90 degrees, four turns come back to 0', () => {
  const { layout } = frozen();
  let r = core.add(layout, 's1', 5, 5);
  const id = r.boardId;
  const seen = [];
  for (let i = 0; i < 4; i++) {
    r = core.rotate(r.layout, id);
    assert.ok(r);
    seen.push(find(r.layout, id).rot);
  }
  assert.deepEqual(seen, [QUARTER, 2 * QUARTER, 3 * QUARTER, 0]);
  assert.equal(core.rotate(layout, 'main-1'), null, 'locked main board');
  assert.ok(core.rotate(layout, 'main-1', UNLOCKED));
  assert.equal(core.rotate(layout, 'nope'), null);
});

test('rotate keeps an arbitrary angle in [0, 2pi)', () => {
  const { layout } = frozen();
  const a = core.add(layout, 's1', 5, 5);
  const l = Object.assign({}, a.layout, { boards: a.layout.boards.map((b) => (b.id === a.boardId ? Object.assign({}, b, { rot: 5.9 }) : b)) });
  const r = core.rotate(l, a.boardId);
  const rot = find(r.layout, a.boardId).rot;
  assert.ok(rot >= 0 && rot < 2 * Math.PI);
  assert.ok(near(rot, 5.9 + QUARTER - 2 * Math.PI, 1e-12));
});

// ---- remove ---------------------------------------------------------------

test('remove deletes one stand board; locked main boards and unknown ids are refused', () => {
  const { layout, before } = frozen();
  const a = core.add(layout, 's1', 5, 5);
  const r = core.remove(a.layout, a.boardId);
  assert.ok(r);
  assert.equal(r.layout.boards.length, layout.boards.length);
  assert.equal(find(r.layout, a.boardId), undefined);
  assert.equal(core.remove(layout, 'main-1'), null);
  assert.equal(core.remove(layout, 'nope'), null);
  assert.equal(JSON.stringify(layout), before);
  assert.ok(core.remove(layout, 'main-1', UNLOCKED));
});

// ---- setSize --------------------------------------------------------------

test('setSize changes w, d, h of a board', () => {
  const { layout } = frozen();
  const a = core.add(layout, 's1', 5, 5);
  const before = JSON.stringify(a.layout);
  const r = core.setSize(a.layout, a.boardId, 0.8, 0.4, 1.5);
  assert.ok(r);
  assert.equal(JSON.stringify(a.layout), before);
  const b = find(r.layout, a.boardId);
  assert.deepEqual([b.w, b.d, b.h], [0.8, 0.4, 1.5]);
  valid(r.layout);
});

test('setSize rejects values that are not finite numbers > 0, and locked main boards', () => {
  const { layout } = frozen();
  const a = core.add(layout, 's1', 5, 5);
  const bad = [[0, 1, 1], [1, -1, 1], [1, 1, NaN], [Infinity, 1, 1], ['1', 1, 1], [1, null, 1], [1, 1, undefined]];
  for (const [w, d, h] of bad) assert.equal(core.setSize(a.layout, a.boardId, w, d, h), null, JSON.stringify([w, d, h]));
  assert.equal(core.setSize(layout, 'main-1', 1, 1, 1), null);
  assert.ok(core.setSize(layout, 'main-1', 1, 1, 1, UNLOCKED));
  assert.equal(core.setSize(layout, 'nope', 1, 1, 1), null);
});

// ---- per-stand sets, distances, label --------------------------------------

test('boardsOf lists the boards of one stand only', () => {
  let { layout } = frozen();
  layout = core.add(layout, 's1', 5, 5).layout;
  layout = core.add(layout, 's2', 15, 5).layout;
  layout = core.add(layout, 's1', 6, 5).layout;
  assert.deepEqual(core.boardsOf(layout, 's1').map((b) => b.standId), ['s1', 's1']);
  assert.equal(core.boardsOf(layout, 's2').length, 1);
  assert.equal(core.boardsOf(layout, 's9').length, 0);
  assert.equal(core.boardsOf(layout, null).length, 0, 'main boards belong to no stand');
});

test('labelText formats wall and hall-edge distances with 2 decimals and a decimal comma', () => {
  assert.equal(core.labelText({ wall: 4.7, hallEdge: 2 }), 'Parete: 4,70 m · Bordo: 2,00 m');
  assert.equal(core.labelText({ wall: 1.234, hallEdge: 2 }), 'Parete: 1,23 m · Bordo: 2,00 m');
  assert.equal(core.labelText({ wall: Infinity, hallEdge: 0.005 }), 'Parete: - · Bordo: 0,01 m');
});

test('distances of a board whose edge is 2 m from the hall edge read "Bordo: 2,00 m"', () => {
  const { layout } = frozen();
  // Footprint-based: centre z 2.15, depth 0.3 -> near edge at z 2.00.
  const a = core.add(layout, 's1', 35, 2.15, { snapOn: false });
  const b = find(a.layout, a.boardId);
  const text = core.labelText(core.distances(b, a.layout.walls, HALL));
  assert.match(text, /^Parete: \d+,\d\d m · Bordo: 2,00 m$/);
});

// ---- footprint clamp --------------------------------------------------------

test('move clamps by the rotated half-extents in every corner', () => {
  const { layout } = frozen();
  let r = core.add(layout, 's1', 5, 5);
  const id = r.boardId;
  const corners = [[-9, -9], [99, -9], [99, 99], [-9, 99]];
  for (const [x, z] of corners) {
    const m = core.move(r.layout, id, x, z);
    const b = find(m.layout, id);
    assert.ok(near(b.x, x < 0 ? 0.3 : HALL.length - 0.3) && near(b.z, z < 0 ? 0.15 : HALL.width - 0.15), JSON.stringify(b));
    valid(m.layout);
  }
  r = core.rotate(r.layout, id); // quarter turn: w now lies along Z
  const m = core.move(r.layout, id, 99, -9);
  const b = find(m.layout, id);
  assert.ok(near(b.x, HALL.length - 0.15) && near(b.z, 0.3), JSON.stringify(b));
  valid(m.layout);
});

test('rotate at the hall edge pulls the board back inside', () => {
  const { layout } = frozen();
  const a = core.add(layout, 's1', 5, 5);
  const m = core.move(a.layout, a.boardId, 99, 99); // (69.7, 19.35) at rot 0
  const r = core.rotate(m.layout, a.boardId);
  const b = find(r.layout, a.boardId);
  // x = 69.7 still fits (ex = 0.15); z is pulled in to W - 0.3 (ez = 0.3).
  assert.ok(near(b.x, HALL.length - 0.3) && near(b.z, HALL.width - 0.3), JSON.stringify(b));
  valid(r.layout);
});

test('setSize at the hall edge pulls the board back inside', () => {
  const { layout } = frozen();
  const a = core.add(layout, 's1', 5, 5);
  const m = core.move(a.layout, a.boardId, -9, 99); // (0.3, 19.35)
  const r = core.setSize(m.layout, a.boardId, 2, 1, 1.2);
  const b = find(r.layout, a.boardId);
  assert.ok(near(b.x, 1) && near(b.z, HALL.width - 0.5), JSON.stringify(b));
  valid(r.layout);
});

test('a footprint that cannot fit in the hall is rejected, not inverted', () => {
  const { layout, before } = frozen();
  const a = core.add(layout, 's1', 5, 5);
  const snap = JSON.stringify(a.layout);
  assert.equal(core.setSize(a.layout, a.boardId, 0.6, HALL.width + 0.5, 1.2), null, 'd wider than the hall');
  assert.equal(core.setSize(a.layout, a.boardId, HALL.length + 1, 0.3, 1.2), null, 'w longer than the hall');
  assert.ok(core.setSize(a.layout, a.boardId, 0.6, HALL.width, 1.2), 'd exactly the hall width fits');
  // 25 m wide fits along X but not once turned along Z.
  const wide = core.setSize(a.layout, a.boardId, 25, 0.3, 1.2);
  assert.ok(wide);
  valid(wide.layout);
  assert.equal(core.rotate(wide.layout, a.boardId), null);
  assert.equal(JSON.stringify(a.layout), snap);
  assert.equal(JSON.stringify(layout), before);
});

test('the initial main boards already fit: the clamp leaves them unchanged', () => {
  const { layout } = frozen();
  for (const b0 of layout.boards) {
    const r = core.move(layout, b0.id, b0.x, b0.z, UNLOCKED);
    assert.ok(r);
    assert.deepEqual(find(r.layout, b0.id), b0);
  }
  valid(layout);
});

test('a board at the clamped edge survives serialize -> parseLayout unchanged', () => {
  const { layout } = frozen();
  const a = core.add(layout, 's1', 5, 5);
  let l = core.move(a.layout, a.boardId, -9, 99).layout;
  l = core.move(core.rotate(l, a.boardId).layout, a.boardId, 99, -9).layout;
  const parsed = parseLayout(serialize(l));
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.layout.boards, l.boards);
});

// ---- stand reassignment on drop ---------------------------------------------

test('standAt returns the stand whose wall bounding box contains the point, else null', () => {
  const { layout } = frozen();
  assert.equal(core.standAt(layout, { x: 7.7, z: 9.75 }), 's1'); // s1: x 5.8..9.7
  assert.equal(core.standAt(layout, { x: 14.5, z: 9.75 }), 's2'); // s2: x 12.6..16.5
  assert.equal(core.standAt(layout, { x: 11, z: 9.75 }), null); // aisle
  assert.equal(core.standAt(layout, { x: 35, z: 2 }), null);
});

test('reassignStand moves a board whose centre is inside another stand to that stand', () => {
  const { layout } = frozen();
  const a = core.add(layout, 's1', 7.7, 9.8);
  const m = core.move(a.layout, a.boardId, 14.5, 9.8); // into s2
  const before = JSON.stringify(m.layout);
  assert.equal(find(m.layout, a.boardId).standId, 's1', 'move alone keeps the stand');
  const r = core.reassignStand(m.layout, a.boardId);
  assert.ok(r);
  assert.equal(r.boardId, a.boardId);
  assert.equal(find(r.layout, a.boardId).standId, 's2');
  assert.equal(JSON.stringify(m.layout), before, 'input not mutated');
  assert.deepEqual(core.boardsOf(r.layout, 's2').map((b) => b.id), [a.boardId]);
  assert.equal(core.boardsOf(r.layout, 's1').length, 0);
  valid(r.layout);
  const parsed = parseLayout(serialize(r.layout));
  assert.ok(parsed.ok);
  assert.equal(find(parsed.layout, a.boardId).standId, 's2', 'saved JSON carries the new stand');
});

test('reassignStand returns null when nothing changes: same stand, no stand, main board, unknown id', () => {
  const { layout } = frozen();
  const a = core.add(layout, 's1', 7.7, 9.8);
  assert.equal(core.reassignStand(a.layout, a.boardId), null, 'already in its stand');
  const out = core.move(a.layout, a.boardId, 11, 9.8); // aisle between s1 and s2
  assert.equal(core.reassignStand(out.layout, a.boardId), null, 'outside every stand keeps the old stand');
  const main = core.move(layout, 'main-1', 7.7, 9.8, UNLOCKED); // main board inside s1
  assert.equal(core.reassignStand(main.layout, 'main-1'), null, 'main boards keep standId null');
  assert.equal(core.reassignStand(layout, 'nope'), null);
});

// ---- cables (power network) -------------------------------------------------------

test('remove deletes the cables of the board; the downstream board switches off', () => {
  const P = require(path.join(__dirname, '../js/power.js'));
  let l = initialLayout();
  const a = core.add(l, 's1', 7, 9);
  l = a.layout;
  const b = core.add(l, 's2', 14, 9);
  l = b.layout;
  l = P.addCable(l, 'main-1', a.boardId).layout;
  l = P.addCable(l, a.boardId, b.boardId).layout;
  assert.equal(P.computePower(l).powered.length, 4);
  const before = JSON.stringify(l);
  const r = core.remove(l, a.boardId);
  assert.equal(JSON.stringify(l), before, 'input not mutated');
  assert.deepEqual(r.layout.cables, []);
  assert.deepEqual(P.computePower(r.layout).powered.sort(), ['main-1', 'main-2']);
  assert.ok(parseLayout(serialize(r.layout)).ok);
  // A layout without cables gets no cables key from remove.
  const plain = core.add(initialLayout(), 's1', 7, 9);
  assert.equal('cables' in core.remove(plain.layout, plain.boardId).layout, false);
});

test('moving, rotating, resizing and re-assigning a board keep its cables', () => {
  const P = require(path.join(__dirname, '../js/power.js'));
  let l = initialLayout();
  const a = core.add(l, 's1', 7, 9);
  l = P.addCable(a.layout, 'main-1', a.boardId).layout;
  const cables = l.cables;
  let m = core.move(l, a.boardId, 14.5, 9.8);
  assert.deepEqual(m.layout.cables, cables);
  const re = core.reassignStand(m.layout, a.boardId);
  assert.equal(find(re.layout, a.boardId).standId, 's2');
  assert.deepEqual(re.layout.cables, cables);
  assert.deepEqual(core.rotate(re.layout, a.boardId).layout.cables, cables);
  assert.deepEqual(core.setSize(re.layout, a.boardId, 1, 1, 1).layout.cables, cables);
  assert.deepEqual(P.computePower(re.layout).feeder[a.boardId], 'main-1');
});

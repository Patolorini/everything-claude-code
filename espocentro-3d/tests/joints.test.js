'use strict';

// Wall joints ("punti d'incontro"): endpoints that share a joint id (wall.j1 /
// wall.j2) form one meeting point and always coincide.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { editorCore: core } = require(path.join(__dirname, '../js/editor.js'));
const { CONFIG, initialLayout } = require(path.join(__dirname, '../js/config.js'));
const G = require(path.join(__dirname, '../js/geometry.js'));
const S = require(path.join(__dirname, '../js/state.js'));

const HALL = CONFIG.hall;
const SNAP = { snapOn: true };
const FREE = { snapOn: false };
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const find = (layout, id) => layout.walls.find((w) => w.id === id);
const W = (id, standId, x1, z1, x2, z2, j) => Object.assign({ id, standId, x1, z1, x2, z2 }, j || {});
const L = (walls) => ({ version: 1, walls, boards: [] });
const pt = (w, end) => (end === 1 ? { x: w.x1, z: w.z1 } : { x: w.x2, z: w.z2 });
const jid = (w, end) => (end === 1 ? w.j1 : w.j2);
const inHall = (w) => [w.x1, w.x2].every((x) => x >= 0 && x <= HALL.length) && [w.z1, w.z2].every((z) => z >= 0 && z <= HALL.width);

// Every joint of the layout has 2+ members that coincide exactly, the layout
// round-trips through parseLayout with its joints, and no wall is invalid.
function valid(layout) {
  const groups = {};
  for (const w of layout.walls) {
    assert.ok(inHall(w), 'wall outside the hall: ' + JSON.stringify(w));
    assert.ok(!G.isDegenerate(w), 'degenerate wall: ' + JSON.stringify(w));
    for (const end of [1, 2]) {
      const j = jid(w, end);
      if (j === undefined) continue;
      assert.equal(typeof j, 'string');
      (groups[j] = groups[j] || []).push(pt(w, end));
    }
  }
  for (const [j, ps] of Object.entries(groups)) {
    assert.ok(ps.length >= 2, 'joint ' + j + ' has a single endpoint');
    for (const p of ps) assert.ok(p.x === ps[0].x && p.z === ps[0].z, 'joint ' + j + ' endpoints do not coincide: ' + JSON.stringify(ps));
  }
  const back = S.parseLayout(S.serialize(layout));
  assert.ok(back.ok, back.error);
  assert.deepEqual(back.layout.walls, layout.walls, 'joints survive serialize / parseLayout');
}
function frozen(layout) {
  return { layout, before: JSON.stringify(layout) };
}

// ---- initial layout ----------------------------------------------------------

test('initialLayout links the four corners of every stand (ids j-<stand>-<n>)', () => {
  const layout = initialLayout();
  valid(layout);
  const ids = new Set();
  for (const w of layout.walls) {
    assert.ok(typeof w.j1 === 'string' && typeof w.j2 === 'string', 'both ends linked: ' + w.id);
    assert.ok(w.j1.startsWith('j-' + w.standId + '-') && w.j2.startsWith('j-' + w.standId + '-'), w.id);
    ids.add(w.j1).add(w.j2);
  }
  assert.equal(ids.size, 36, '4 corners x 9 stands');
  assert.ok(ids.has('j-s1-1'));
  for (const id of ids) assert.equal(core.jointMembers(layout, id).length, 2, id);
});

// ---- jointMembers -------------------------------------------------------------

test('jointMembers lists {wallId, end} in wall order; unknown ids give []', () => {
  const layout = initialLayout();
  // s1 corners: w1 (5.8,6.7)-(9.7,6.7); corner 1 = w4.e2 + w1.e1.
  assert.deepEqual(core.jointMembers(layout, 'j-s1-1'), [{ wallId: 's1-w1', end: 1 }, { wallId: 's1-w4', end: 2 }]);
  assert.deepEqual(core.jointMembers(layout, 'j-s1-2'), [{ wallId: 's1-w1', end: 2 }, { wallId: 's1-w2', end: 1 }]);
  assert.deepEqual(core.jointMembers(layout, 'nope'), []);
  assert.deepEqual(core.jointMembers(null, 'j-s1-1'), []);
});

// ---- link --------------------------------------------------------------------

test('link joins two close endpoints at endpoint A (snapped) and leaves the input alone', () => {
  const { layout, before } = frozen(L([W('a', 's1', 0, 1, 5, 1), W('b', 's2', 5.12, 1.04, 5.12, 6)]));
  const r = core.link(layout, 'a', 2, 'b', 1, SNAP);
  assert.ok(r);
  const a = find(r.layout, 'a');
  const b = find(r.layout, 'b');
  assert.ok(typeof a.j2 === 'string' && a.j2 === b.j1, JSON.stringify([a, b]));
  assert.ok(a.x2 === 5 && a.z2 === 1 && b.x1 === 5 && b.z1 === 1, JSON.stringify([a, b]));
  assert.equal(a.j1, undefined);
  assert.equal(JSON.stringify(layout), before, 'input not mutated');
  valid(r.layout);
});

test('link without snap keeps endpoint A exactly; with snap A goes on the grid', () => {
  const layout = L([W('a', 's1', 0, 1, 5.03, 1), W('b', 's2', 5.2, 1, 5.2, 6)]);
  const free = core.link(layout, 'a', 2, 'b', 1, FREE);
  assert.equal(find(free.layout, 'b').x1, 5.03);
  const snapped = core.link(layout, 'a', 2, 'b', 1, SNAP);
  assert.equal(find(snapped.layout, 'b').x1, 5);
  assert.equal(find(snapped.layout, 'a').x2, 5);
});

test('link rejects endpoints farther than 0.3 m, bad ends, unknown ids, the same wall and an existing joint', () => {
  const layout = L([W('a', 's1', 0, 1, 5, 1), W('b', 's2', 5.31, 1, 5.31, 6), W('c', 's2', 5.2, 1, 9, 1)]);
  assert.equal(core.link(layout, 'a', 2, 'b', 1, FREE), null, '0.31 m apart');
  assert.ok(core.link(layout, 'a', 2, 'c', 1, FREE), '0.2 m apart is fine');
  assert.equal(core.link(layout, 'a', 3, 'c', 1, FREE), null);
  assert.equal(core.link(layout, 'a', 2, 'c', 0, FREE), null);
  assert.equal(core.link(layout, 'zz', 2, 'c', 1, FREE), null);
  assert.equal(core.link(layout, 'a', 2, 'zz', 1, FREE), null);
  assert.equal(core.link(layout, 'a', 2, 'a', 2, FREE), null, 'same endpoint');
  assert.equal(core.link(layout, 'a', 1, 'a', 2, FREE), null, 'both ends of one wall');
  const linked = core.link(layout, 'a', 2, 'c', 1, FREE).layout;
  assert.equal(core.link(linked, 'a', 2, 'c', 1, FREE), null, 'already in the same joint');
  assert.equal(core.link(linked, 'c', 1, 'a', 2, FREE), null, 'already in the same joint (reversed)');
});

test('link rejects a joint that would make a wall degenerate (input unchanged)', () => {
  // b is 0.2 m long; pulling its end 1 onto a.e2 would leave 0.03 m.
  const { layout, before } = frozen(L([W('a', 's1', 0, 1, 5, 1), W('b', 's2', 5.17, 1, 5.03, 1)]));
  assert.equal(core.link(layout, 'a', 2, 'b', 1, FREE), null);
  assert.equal(JSON.stringify(layout), before);
});

test('link merges joints: a third wall joins an existing corner (joint with 3 members)', () => {
  const layout = initialLayout();
  // s1 corner 2 is at (9.7, 6.7). A free wall c ends 0.1 m away.
  layout.walls.push(W('c', 's2', 9.8, 6.7, 12, 6.7));
  const r = core.link(layout, 's1-w1', 2, 'c', 1, SNAP);
  assert.ok(r);
  const members = core.jointMembers(r.layout, 'j-s1-2');
  assert.deepEqual(members, [{ wallId: 's1-w1', end: 2 }, { wallId: 's1-w2', end: 1 }, { wallId: 'c', end: 1 }]);
  assert.ok(find(r.layout, 'c').x1 === 9.7 && find(r.layout, 'c').z1 === 6.7);
  valid(r.layout);
});

test('link merges two existing joints into one (all members move to the point)', () => {
  // Joint P: a.e2 + b.e1 at (5, 1); joint Q: c.e1 + d.e1 at (5.2, 1).
  const layout = L([
    W('a', 's1', 0, 1, 5, 1, { j2: 'P' }), W('b', 's1', 5, 1, 5, 6, { j1: 'P' }),
    W('c', 's2', 5.2, 1, 9, 1, { j1: 'Q' }), W('d', 's2', 5.2, 1, 5.2, 0, { j1: 'Q' })
  ]);
  const r = core.link(layout, 'c', 1, 'a', 2, FREE);
  assert.ok(r);
  const j = find(r.layout, 'a').j2;
  assert.equal(core.jointMembers(r.layout, j).length, 4);
  for (const id of ['a', 'b', 'c', 'd']) {
    const w = find(r.layout, id);
    const end = id === 'a' ? 2 : 1;
    assert.deepEqual(pt(w, end), { x: 5.2, z: 1 }, id + ' moved to endpoint A (c.e1)');
    assert.equal(jid(w, end), j);
  }
  valid(r.layout);
});

test('new joint ids never clash with ids already in the layout', () => {
  const layout = L([
    W('a', 's1', 0, 1, 5, 1, { j1: 'j-1' }), W('x', 's1', 0, 1, 0, 5, { j1: 'j-1' }),
    W('b', 's2', 5, 1, 5, 6, { j2: 'j-2' }), W('y', 's2', 9, 9, 5, 6, { j2: 'j-2' }),
    W('c', 's3', 5.1, 1, 9, 1)
  ]);
  const r = core.link(layout, 'a', 2, 'c', 1, FREE);
  const j = find(r.layout, 'a').j2;
  assert.ok(j && j !== 'j-1' && j !== 'j-2', j);
  valid(r.layout);
});

// ---- autoLink ----------------------------------------------------------------

test('autoLink links each endpoint to every endpoint within tol and counts the links', () => {
  const layout = L([
    W('a', 's1', 2, 2, 8, 2),
    W('b', 's2', 8.1, 2.1, 8.1, 6), // near a.e2
    W('c', 's3', 7.9, 2, 7.9, 0.5), // near a.e2
    W('d', 's4', 2.2, 2, 2.2, 6), // near a.e1
    W('e', 's5', 2.6, 2, 2.6, 6) // 0.6 m from a.e1: too far
  ]);
  const { before } = frozen(layout);
  const r = core.autoLink(layout, 'a', 0.3, SNAP);
  assert.ok(r);
  assert.equal(r.links, 3);
  const a = find(r.layout, 'a');
  assert.deepEqual(core.jointMembers(r.layout, a.j2).map((m) => m.wallId).sort(), ['a', 'b', 'c']);
  assert.deepEqual(core.jointMembers(r.layout, a.j1).map((m) => m.wallId).sort(), ['a', 'd']);
  assert.equal(find(r.layout, 'e').j1, undefined);
  assert.deepEqual(pt(find(r.layout, 'b'), 1), { x: 8, z: 2 });
  assert.equal(JSON.stringify(layout), before);
  valid(r.layout);
});

test('autoLink with nothing near returns 0 links and the same walls; unknown id is null', () => {
  const layout = L([W('a', 's1', 2, 2, 8, 2), W('b', 's2', 20, 2, 20, 6)]);
  const r = core.autoLink(layout, 'a');
  assert.equal(r.links, 0);
  assert.deepEqual(r.layout.walls, layout.walls);
  assert.equal(core.autoLink(layout, 'zz'), null);
});

test('autoLink honours a wider tol and does not count endpoints already joined', () => {
  const layout = L([W('a', 's1', 2, 2, 8, 2), W('b', 's2', 8.5, 2, 8.5, 6)]);
  assert.equal(core.autoLink(layout, 'a').links, 0, 'default tol 0.3');
  const r = core.autoLink(layout, 'a', 0.6);
  assert.equal(r.links, 1);
  assert.equal(core.autoLink(r.layout, 'a', 0.6).links, 0, 'already linked');
  // Initial layout: every corner is already linked.
  assert.equal(core.autoLink(initialLayout(), 's1-w1').links, 0);
});

test('autoLink skips a link that would make a wall degenerate and keeps the rest', () => {
  // b is 0.16 m long and lies on a's line: its end 2 (0.04 m from a.e2) can
  // join, its end 1 cannot (b would collapse onto one point).
  const layout = L([W('a', 's1', 2, 2, 8, 2), W('b', 's2', 8.2, 2, 8.04, 2), W('c', 's3', 8, 2.2, 8, 6)]);
  const r = core.autoLink(layout, 'a', 0.3, FREE);
  assert.ok(r);
  assert.equal(r.links, 2);
  const a = find(r.layout, 'a');
  assert.deepEqual(core.jointMembers(r.layout, a.j2).map((m) => m.wallId + '.' + m.end), ['a.2', 'b.2', 'c.1']);
  assert.equal(find(r.layout, 'b').j1, undefined);
  valid(r.layout);
});

// ---- unlink ------------------------------------------------------------------

test('unlink detaches both ends of a wall; joints left with one endpoint dissolve', () => {
  const layout = initialLayout();
  const { before } = frozen(layout);
  const r = core.unlink(layout, 's1-w1');
  assert.ok(r);
  const w1 = find(r.layout, 's1-w1');
  assert.equal(w1.j1, undefined);
  assert.equal(w1.j2, undefined);
  assert.ok(!('j1' in w1) && !('j2' in w1), 'fields removed');
  assert.equal(find(r.layout, 's1-w4').j2, undefined, 'corner 1 dissolved');
  assert.equal(find(r.layout, 's1-w2').j1, undefined, 'corner 2 dissolved');
  assert.equal(find(r.layout, 's1-w2').j2, 'j-s1-3', 'other corners kept');
  assert.deepEqual(pt(find(r.layout, 's1-w1'), 1), pt(find(layout, 's1-w1'), 1), 'nothing moves');
  assert.equal(JSON.stringify(layout), before);
  valid(r.layout);
});

test('unlink of one member of a 3-way joint keeps the other two linked', () => {
  const layout = initialLayout();
  layout.walls.push(W('c', 's2', 9.7, 6.7, 12, 6.7, { j1: 'j-s1-2' }));
  valid(layout);
  const r = core.unlink(layout, 'c');
  assert.deepEqual(core.jointMembers(r.layout, 'j-s1-2'), [{ wallId: 's1-w1', end: 2 }, { wallId: 's1-w2', end: 1 }]);
  valid(r.layout);
});

test('unlink returns null for an unknown wall or a wall with no joint', () => {
  const layout = L([W('a', 's1', 2, 2, 8, 2)]);
  assert.equal(core.unlink(layout, 'a'), null);
  assert.equal(core.unlink(layout, 'zz'), null);
});

// ---- stretch -----------------------------------------------------------------

test('stretch of a joined endpoint moves every endpoint of the joint', () => {
  const { layout, before } = frozen(initialLayout());
  const r = core.stretch(layout, 's1-w1', 2, 10.24, 6.01, SNAP);
  assert.ok(r);
  assert.deepEqual(pt(find(r.layout, 's1-w1'), 2), { x: 10.2, z: 6 });
  assert.deepEqual(pt(find(r.layout, 's1-w2'), 1), { x: 10.2, z: 6 }, 'linked wall follows');
  assert.deepEqual(pt(find(r.layout, 's1-w2'), 2), pt(find(layout, 's1-w2'), 2), 'its far end stays');
  assert.equal(JSON.stringify(layout), before);
  valid(r.layout);
});

test('stretch of a 3-member joint moves all three', () => {
  const layout = initialLayout();
  layout.walls.push(W('c', 's2', 9.7, 6.7, 12, 6.7, { j1: 'j-s1-2' }));
  const r = core.stretch(layout, 'c', 1, 9.7, 5, SNAP);
  for (const m of core.jointMembers(r.layout, 'j-s1-2')) assert.deepEqual(pt(find(r.layout, m.wallId), m.end), { x: 9.7, z: 5 }, m.wallId);
  valid(r.layout);
});

test('stretch is rejected when propagation makes a linked wall degenerate', () => {
  // s1-w2 runs (9.7, 6.7) -> (9.7, 12.8). Moving corner 2 onto (9.7, 12.8)
  // would collapse s1-w2, although s1-w1 itself stays long.
  const { layout, before } = frozen(initialLayout());
  assert.equal(core.stretch(layout, 's1-w1', 2, 9.7, 12.8, SNAP), null);
  assert.equal(core.stretch(layout, 's1-w1', 2, 9.71, 12.79, FREE), null);
  assert.equal(JSON.stringify(layout), before);
});

test('chain A-B-C: stretching the A-B joint moves B but not the B-C joint', () => {
  const layout = L([
    W('A', 's1', 2, 2, 6, 2, { j2: 'ab' }),
    W('B', 's1', 6, 2, 6, 8, { j1: 'ab', j2: 'bc' }),
    W('C', 's1', 6, 8, 12, 8, { j1: 'bc' })
  ]);
  const r = core.stretch(layout, 'A', 2, 7, 3, SNAP);
  assert.deepEqual(pt(find(r.layout, 'B'), 1), { x: 7, z: 3 });
  assert.deepEqual(pt(find(r.layout, 'B'), 2), { x: 6, z: 8 }, 'B.e2 stays');
  assert.deepEqual(find(r.layout, 'C'), find(layout, 'C'), 'C untouched');
  valid(r.layout);
  // Moving the B-C joint onto B.e1 collapses B: rejected.
  assert.equal(core.stretch(layout, 'C', 1, 6, 2, SNAP), null);
});

// ---- move --------------------------------------------------------------------

test('move drags the joints of both ends: linked walls stretch and stay connected', () => {
  const { layout, before } = frozen(initialLayout());
  const r = core.move(layout, 's1-w1', 0, -1, SNAP);
  assert.ok(r);
  const w1 = find(r.layout, 's1-w1');
  assert.deepEqual(pt(w1, 1), { x: 5.8, z: 5.7 });
  assert.deepEqual(pt(w1, 2), { x: 9.7, z: 5.7 });
  assert.deepEqual(pt(find(r.layout, 's1-w4'), 2), { x: 5.8, z: 5.7 }, 'w4 follows corner 1');
  assert.deepEqual(pt(find(r.layout, 's1-w2'), 1), { x: 9.7, z: 5.7 }, 'w2 follows corner 2');
  assert.deepEqual(find(r.layout, 's1-w3'), find(layout, 's1-w3'), 'opposite wall untouched');
  assert.equal(JSON.stringify(layout), before);
  valid(r.layout);
});

test('chain A-B-C: moving A pulls B by one end only; C is untouched', () => {
  const layout = L([
    W('A', 's1', 2, 2, 6, 2, { j2: 'ab' }),
    W('B', 's1', 6, 2, 6, 8, { j1: 'ab', j2: 'bc' }),
    W('C', 's1', 6, 8, 12, 8, { j1: 'bc' })
  ]);
  const r = core.move(layout, 'A', 1, 0, SNAP);
  assert.deepEqual(pt(find(r.layout, 'B'), 1), { x: 7, z: 2 });
  assert.deepEqual(pt(find(r.layout, 'B'), 2), { x: 6, z: 8 });
  assert.deepEqual(find(r.layout, 'C'), find(layout, 'C'));
  valid(r.layout);
});

test('move is rejected when propagation makes a linked wall degenerate', () => {
  // Moving s1-w1 down by its neighbour's full length collapses s1-w2 and s1-w4.
  const { layout, before } = frozen(initialLayout());
  assert.equal(core.move(layout, 's1-w1', 0, 6.1, SNAP), null);
  assert.equal(JSON.stringify(layout), before);
});

test('move is rejected when propagation would leave a linked wall outside the hall', () => {
  // Defensive rule: with consistent joints every member is sent to a point the
  // edit already clamped, so this needs a hall (opts.hall) smaller than the
  // layout: A stays inside it, but the wall it drags has its far end beyond.
  const hall = { length: 10, width: 10, height: 6.5 };
  const layout = L([W('A', 's1', 2, 2, 6, 2, { j2: 'ab' }), W('B', 's1', 6, 2, 12, 2, { j1: 'ab' })]);
  assert.equal(core.move(layout, 'A', 0, 1, { snapOn: true, hall }), null);
  assert.equal(core.stretch(layout, 'A', 2, 6, 3, { snapOn: true, hall }), null);
  assert.ok(core.move(layout, 'A', 0, 1, SNAP), 'fine in the real hall');
});

// ---- rotate ------------------------------------------------------------------

test('rotate drags the joints of both ends and keeps the linked walls connected', () => {
  const layout = initialLayout();
  const r = core.rotate(layout, 's1-w1', 15, SNAP);
  assert.ok(r);
  const w1 = find(r.layout, 's1-w1');
  assert.deepEqual(pt(find(r.layout, 's1-w4'), 2), pt(w1, 1));
  assert.deepEqual(pt(find(r.layout, 's1-w2'), 1), pt(w1, 2));
  valid(r.layout);
});

test('rotate is rejected when propagation makes a linked wall degenerate', () => {
  // B hangs off A.e2 and points back along A to just above A.e1.
  const layout = L([W('A', 's1', 2, 2, 6, 2, { j2: 'ab' }), W('B', 's1', 6, 2, 2, 2.02, { j1: 'ab' })]);
  // Rotating A by 180 degrees sends A.e2 to (2, 2): B collapses to 0.02 m.
  assert.equal(core.rotate(layout, 'A', 180, FREE), null);
});

// ---- remove ------------------------------------------------------------------

test('remove takes the wall out of its joints; 2-member joints dissolve', () => {
  const layout = initialLayout();
  const r = core.remove(layout, 's1-w1');
  assert.equal(find(r.layout, 's1-w4').j2, undefined);
  assert.equal(find(r.layout, 's1-w2').j1, undefined);
  assert.ok(!('j1' in find(r.layout, 's1-w2')), 'field removed, not undefined');
  assert.equal(find(r.layout, 's1-w2').j2, 'j-s1-3');
  valid(r.layout);
});

test('remove of one member of a 3-member joint keeps the joint for the other two', () => {
  const layout = initialLayout();
  layout.walls.push(W('c', 's2', 9.7, 6.7, 12, 6.7, { j1: 'j-s1-2' }));
  const r = core.remove(layout, 's1-w1');
  assert.deepEqual(core.jointMembers(r.layout, 'j-s1-2'), [{ wallId: 's1-w2', end: 1 }, { wallId: 'c', end: 1 }]);
  valid(r.layout);
});

// ---- state: serialize / parseLayout -------------------------------------------

test('serialize / parseLayout keep j1 / j2 (round trip) and never add undefined keys', () => {
  const layout = initialLayout();
  layout.walls.push(W('free', 's10', 30, 2, 33, 2));
  const back = S.parseLayout(S.serialize(layout));
  assert.ok(back.ok, back.error);
  assert.deepEqual(back.layout.walls, layout.walls);
  assert.deepEqual(Object.keys(find(back.layout, 'free')).sort(), ['id', 'standId', 'x1', 'x2', 'z1', 'z2']);
});

test('old layouts without joints still load', () => {
  const doc = { version: 1, walls: [W('a', 's1', 1, 1, 3, 1)], boards: [] };
  const r = S.parseLayout(JSON.stringify(doc));
  assert.ok(r.ok);
  assert.deepEqual(r.layout.walls[0], W('a', 's1', 1, 1, 3, 1));
});

test('parseLayout rejects joint ids that are not non-empty strings (nothing half-applied)', () => {
  for (const bad of ['', 5, null, true, {}, ['j'], 0]) {
    const doc = { version: 1, walls: [W('a', 's1', 1, 1, 3, 1, { j2: 'k' }), W('b', 's1', 3, 1, 3, 4, { j1: bad })], boards: [] };
    const r = S.parseLayout(JSON.stringify(doc));
    assert.equal(r.ok, false, JSON.stringify(bad));
    assert.ok(typeof r.error === 'string' && r.error.length > 0);
    assert.equal('layout' in r, false);
  }
});

test('parseLayout drops a joint whose endpoints are more than 0.05 m apart (no error)', () => {
  const doc = L([W('a', 's1', 1, 1, 3, 1, { j2: 'k' }), W('b', 's1', 3.06, 1, 3.06, 4, { j1: 'k' }),
    W('c', 's1', 3.06, 4, 8, 4, { j1: 'm' }), W('d', 's1', 3.1, 4.03, 3.1, 9, { j1: 'm' })]);
  const r = S.parseLayout(JSON.stringify(doc));
  assert.ok(r.ok, r.error);
  assert.ok(!('j2' in find(r.layout, 'a')) && !('j1' in find(r.layout, 'b')), 'k dropped');
  // m: 0.05 m apart (0.04, 0.03) -> kept, members made to coincide exactly.
  assert.equal(find(r.layout, 'c').j1, 'm');
  assert.deepEqual(pt(find(r.layout, 'd'), 1), pt(find(r.layout, 'c'), 1));
  valid(r.layout);
});

test('parseLayout drops a joint with a single endpoint and one holding both ends of a wall', () => {
  const doc = L([W('a', 's1', 1, 1, 3, 1, { j1: 'solo' }), W('b', 's1', 5, 5, 6, 5, { j1: 'self', j2: 'self' })]);
  const r = S.parseLayout(JSON.stringify(doc));
  assert.ok(r.ok, r.error);
  assert.ok(!('j1' in find(r.layout, 'a')));
  for (const w of r.layout.walls) assert.ok(!('j1' in w) && !('j2' in w), JSON.stringify(w));
});

test('parseLayout drops a joint whose member wall was dropped as degenerate', () => {
  const doc = L([W('a', 's1', 1, 1, 3, 1, { j2: 'k' }), W('gone', 's1', 3, 1, 3, 1, { j1: 'k' })]);
  const r = S.parseLayout(JSON.stringify(doc));
  assert.ok(r.ok);
  assert.deepEqual(r.layout.walls, [W('a', 's1', 1, 1, 3, 1)]);
});

test('saveLocal / loadLocal keep the joints', () => {
  const data = {};
  const st = { setItem: (k, v) => { data[k] = v; }, getItem: (k) => (k in data ? data[k] : null) };
  const layout = initialLayout();
  assert.ok(S.saveLocal(layout, st).ok);
  const back = S.loadLocal(st);
  assert.ok(back.ok);
  assert.deepEqual(back.layout.walls, layout.walls);
});

// ---- geometry: clearance -----------------------------------------------------

test('clearanceWarnings skips the gap between two walls of different stands that share a joint', () => {
  const a = W('a', 's1', 2, 2, 8, 2, { j2: 'k' });
  const b = W('b', 's2', 8, 2, 8, 8, { j1: 'k' });
  assert.deepEqual(G.clearanceWarnings([a, b], [], 1.2), []);
  // Same walls without the joint: a 0 m gap.
  const plain = [W('a', 's1', 2, 2, 8, 2), W('b', 's2', 8, 2, 8, 8)];
  assert.equal(G.clearanceWarnings(plain, [], 1.2).length, 1);
  // A joint on a different end does not count as shared.
  const other = [W('a', 's1', 2, 2, 8, 2, { j1: 'p' }), W('b', 's2', 8, 2, 8, 8, { j2: 'q' })];
  assert.equal(G.clearanceWarnings(other, [], 1.2).length, 1);
  // A third wall of s2 that is close but not in the joint still warns.
  const c = W('c', 's2', 8.5, 2.5, 8.5, 6);
  assert.equal(G.clearanceWarnings([a, b, c], [], 1.2).length, 1);
});

// ---- marker data: joints and link candidates ----------------------------------

test('joints lists every joint with 2+ endpoints at its point', () => {
  const layout = initialLayout();
  const js = core.joints(layout);
  assert.equal(js.length, 36);
  const j = js.find((x) => x.id === 'j-s1-2');
  assert.deepEqual(j, { id: 'j-s1-2', x: 9.7, z: 6.7, members: 2 });
  assert.deepEqual(core.joints(L([W('a', 's1', 1, 1, 3, 1)])), []);
});

test('linkCandidates: unlinked endpoints of different walls closer than 0.3 m, deduplicated', () => {
  const layout = initialLayout();
  assert.deepEqual(core.linkCandidates(layout), [], 'every corner of the initial layout is linked');
  layout.walls.push(W('n', 's2', 9.7, 6.7, 12.6, 6.7)); // touches s1 corner 2 and s2 corner 1
  layout.walls.push(W('far', 's3', 40, 2, 44, 2));
  const cs = core.linkCandidates(layout);
  assert.deepEqual(cs.map((p) => [p.x, p.z]).sort(), [[12.6, 6.7], [9.7, 6.7]].sort());
  // Once n is linked at end 1, only its end 2 is left.
  const r = core.link(layout, 'n', 1, 's1-w1', 2, SNAP);
  assert.deepEqual(core.linkCandidates(r.layout).map((p) => [p.x, p.z]), [[12.6, 6.7]]);
  // 0.29 m apart: candidate; 0.31 m: not.
  assert.equal(core.linkCandidates(L([W('a', 's1', 1, 1, 3, 1), W('b', 's1', 3.29, 1, 5, 1)])).length, 2);
  assert.equal(core.linkCandidates(L([W('a', 's1', 1, 1, 3, 1), W('b', 's1', 3.31, 1, 5, 1)])).length, 0);
});

test('joint and candidate marker colours are neutral grey and differ from the endpoint handle', () => {
  const { OVERLAY_COLORS: O } = require(path.join(__dirname, '../js/editor.js'));
  for (const k of ['joint', 'jointRing', 'candidate']) {
    assert.ok(k in O, 'OVERLAY_COLORS.' + k + ' missing');
    const v = O[k];
    assert.ok(((v >> 16) & 255) === ((v >> 8) & 255) && ((v >> 8) & 255) === (v & 255), k + ' is not grey');
  }
  assert.notEqual(O.joint, O.endpoint, 'a joint looks different from a plain endpoint');
});

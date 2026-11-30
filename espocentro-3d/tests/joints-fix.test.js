'use strict';

// Review fixes for the wall joints (2026-11-30):
// - joint hit radius / marker size capped by the on-screen wall length;
// - one-time migration of legacy layouts (no j1 / j2 at all): the touching
//   endpoints of each stand are joined again on load;
// - link candidates use the same "<= tol + 1e-9" test as link / autoLink.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { editorCore: core } = require(path.join(__dirname, '../js/editor.js'));
const { initialLayout } = require(path.join(__dirname, '../js/config.js'));
const G = require(path.join(__dirname, '../js/geometry.js'));
const S = require(path.join(__dirname, '../js/state.js'));
const F = require(path.join(__dirname, '../js/files.js'));

const W = (id, standId, x1, z1, x2, z2, j) => Object.assign({ id, standId, x1, z1, x2, z2 }, j || {});
const L = (walls) => ({ version: 1, walls, boards: [] });
const strip = (layout) => Object.assign({}, layout, {
  walls: layout.walls.map((w) => { const o = Object.assign({}, w); delete o.j1; delete o.j2; return o; })
});
const jointIds = (layout) => {
  const s = new Set();
  for (const w of layout.walls) { if (w.j1) s.add(w.j1); if (w.j2) s.add(w.j2); }
  return s;
};

// ---- joint hit / marker sizing ------------------------------------------------

test('jointSizePx: 15 px hit (13 drawn) on long walls, a quarter of the wall on short ones, never under 6 px', () => {
  assert.equal(typeof core.jointSizePx, 'function');
  assert.deepEqual(core.jointSizePx(200), { hit: 15, r: 13, cand: 18 });
  assert.deepEqual(core.jointSizePx(60), { hit: 15, r: 13, cand: 18 });
  const mid = core.jointSizePx(40); // 0.25 * 40 = 10 px
  assert.equal(mid.hit, 10);
  assert.ok(Math.abs(mid.r - 13 * 10 / 15) < 1e-9);
  assert.ok(Math.abs(mid.cand - 18 * 10 / 15) < 1e-9);
  // Phone fit zoom: about 5.3 px/m, a 3.9 m wall is about 20.7 px.
  const phone = core.jointSizePx(3.9 * 5.3);
  assert.equal(phone.hit, 6);
  assert.ok(phone.hit * 2 < 3.9 * 5.3, 'the two end nodes leave the middle of the wall free');
  assert.ok(phone.r < 13 && phone.r > 0);
  for (const bad of [0, -5, NaN, undefined]) assert.equal(core.jointSizePx(bad).hit, 6, String(bad));
  assert.equal(core.jointSizePx(Infinity).hit, 15);
});

test('shortestWallAt: the shortest wall with an endpoint at the point (Infinity when none)', () => {
  assert.equal(typeof core.shortestWallAt, 'function');
  const layout = L([W('a', 's1', 0, 0, 4, 0), W('b', 's1', 4, 0, 4, 1.5), W('c', 's1', 10, 0, 12, 0)]);
  assert.equal(core.shortestWallAt(layout, 4, 0), 1.5);
  assert.equal(core.shortestWallAt(layout, 0, 0), 4);
  assert.equal(core.shortestWallAt(layout, 5, 5), Infinity);
  assert.equal(core.shortestWallAt(null, 0, 0), Infinity);
});

// ---- link candidates: same comparison as link / autoLink -----------------------

test('linkCandidates accepts endpoints exactly LINK_TOL apart, like link does', () => {
  const layout = L([W('a', 's1', 7, 1, 10, 1), W('b', 's1', 10.3, 1, 13, 1)]);
  assert.ok(Math.hypot(10.3 - 10, 0) > 0.3, 'float distance is just above 0.3');
  assert.ok(core.link(layout, 'a', 2, 'b', 1, { snapOn: false }), 'link accepts it');
  assert.equal(core.linkCandidates(layout).length, 2, 'so the hollow marker must show it');
});

// ---- legacy migration ------------------------------------------------------------

test('migrateLegacyJoints: a legacy initial layout gets its 36 corner joints back (ids j-<stand>-<n>)', () => {
  assert.equal(typeof S.migrateLegacyJoints, 'function');
  const legacy = strip(initialLayout());
  const before = JSON.stringify(legacy);
  const r = S.migrateLegacyJoints(legacy);
  assert.equal(JSON.stringify(legacy), before, 'input not mutated');
  assert.equal(r.joints, 36);
  assert.deepEqual(r.layout.walls, initialLayout().walls);
  assert.equal(core.joints(r.layout).length, 36);
  assert.ok(core.joints(r.layout).every((j) => j.members === 2));
});

test('migrateLegacyJoints never joins walls of different stands', () => {
  const legacy = strip(initialLayout());
  // s2 wall touching the s1 corner (9.7, 6.7) and the s2 corner (12.6, 6.7).
  legacy.walls.push(W('s2-w9', 's2', 9.7, 6.7, 12.6, 6.7));
  // s3 wall ending exactly on an s4 corner.
  legacy.walls.push(W('s3-w9', 's3', 24, 6.7, 26.2, 6.7));
  const r = S.migrateLegacyJoints(legacy);
  const byId = (id) => r.layout.walls.find((w) => w.id === id);
  const n = byId('s2-w9');
  assert.equal(n.j1, undefined, 'not joined to the s1 corner');
  assert.equal(n.j2, 'j-s2-1', 'joined to its own stand corner');
  assert.equal(byId('s2-w1').j1, 'j-s2-1');
  assert.equal(r.joints, 36, 'the s2 corner joint just has a third member');
  assert.equal(core.jointMembers(r.layout, 'j-s2-1').length, 3);
  const m = byId('s3-w9');
  assert.equal(m.j1, undefined);
  assert.equal(m.j2, undefined, 'not joined to the s4 corner');
  for (const j of core.joints(r.layout)) {
    const stands = new Set(core.jointMembers(r.layout, j.id).map((x) => r.layout.walls.find((w) => w.id === x.wallId).standId));
    assert.equal(stands.size, 1, j.id + ' spans stands');
  }
});

test('migrateLegacyJoints joins endpoints within 0.05 m (made exact) and not farther apart', () => {
  const r = S.migrateLegacyJoints(L([
    W('a', 's1', 0, 0, 4, 0), W('b', 's1', 4.04, 0, 4, 3), // 0.04 m: joined
    W('c', 's2', 10, 0, 14, 0), W('d', 's2', 14.07, 0, 14, 3) // 0.07 m: not joined
  ]));
  assert.equal(r.joints, 1);
  const a = r.layout.walls[0];
  const b = r.layout.walls[1];
  assert.equal(a.j2, 'j-s1-1');
  assert.equal(b.j1, 'j-s1-1');
  assert.equal(b.x1, a.x2, 'made exact');
  assert.equal(r.layout.walls[2].j2, undefined);
  assert.equal(r.layout.walls[3].j1, undefined);
});

test('migrateLegacyJoints does not touch a layout that already has any joint (also a partial set)', () => {
  const full = initialLayout();
  const r1 = S.migrateLegacyJoints(full);
  assert.equal(r1.joints, 0);
  assert.equal(r1.layout, full, 'same object back');
  // Partial: only one corner of s1 is linked; the other touching corners stay free.
  const partial = strip(initialLayout());
  partial.walls[0] = Object.assign({}, partial.walls[0], { j1: 'j-x' });
  partial.walls[3] = Object.assign({}, partial.walls[3], { j2: 'j-x' });
  const r2 = S.migrateLegacyJoints(partial);
  assert.equal(r2.joints, 0);
  assert.equal(r2.layout, partial);
  assert.deepEqual([...jointIds(r2.layout)], ['j-x']);
});

test('migrateLegacyJoints: a stand whose walls do not touch gets no joints', () => {
  const layout = L([W('a', 's1', 0, 0, 4, 0), W('b', 's1', 5, 0, 5, 3), W('c', 's1', 0, 5, 4, 5)]);
  const r = S.migrateLegacyJoints(layout);
  assert.equal(r.joints, 0);
  assert.equal(r.layout, layout);
});

test('migrateLegacyJoints skips a whole cluster that would make a wall degenerate', () => {
  // b is 0.06 m long (not degenerate); c's end sits 0.03 m from both ends of
  // b, so a.e2, b.e1, b.e2 and c.e1 form one cluster. Joining it would
  // collapse b: the whole cluster is skipped, nothing of it is half-joined.
  const b = W('b', 's1', 4, 0, 4.06, 0);
  assert.ok(!G.isDegenerate(b));
  const layout = L([W('a', 's1', 0, 0, 4, 0), b, W('c', 's1', 4.03, 0, 4.03, 3),
    W('d', 's2', 10, 0, 14, 0), W('e', 's2', 14, 0, 14, 3)]);
  const r = S.migrateLegacyJoints(layout);
  for (const w of r.layout.walls) assert.ok(!G.isDegenerate(w), 'degenerate ' + JSON.stringify(w));
  const byId = (id) => r.layout.walls.find((w) => w.id === id);
  assert.equal(byId('a').j2, undefined);
  assert.equal(byId('b').j1, undefined);
  assert.equal(byId('b').j2, undefined);
  assert.equal(byId('c').j1, undefined);
  assert.deepEqual(byId('b'), b, 'the skipped wall did not move');
  // The s2 corner is joined whatever happened to s1.
  assert.equal(byId('d').j2, 'j-s2-1');
  assert.equal(r.joints, 1);
});

test('migrateLegacyJoints skips joint ids already in use and is idempotent', () => {
  const r = S.migrateLegacyJoints(strip(initialLayout()));
  const again = S.migrateLegacyJoints(r.layout);
  assert.equal(again.joints, 0);
  assert.equal(again.layout, r.layout);
  // A stand id whose generated ids would collide with another stand's.
  const odd = S.migrateLegacyJoints(L([
    W('p1', 's1', 0, 0, 4, 0), W('p2', 's1', 4, 0, 4, 3),
    W('q1', 's1', 10, 0, 14, 0), W('q2', 's1', 14, 0, 14, 3)
  ]));
  assert.deepEqual([...jointIds(odd.layout)].sort(), ['j-s1-1', 'j-s1-2']);
});

test('migrateLegacyJoints output round-trips through parseLayout with its joints', () => {
  const parsed = S.parseLayout(JSON.stringify(strip(initialLayout())));
  assert.ok(parsed.ok);
  assert.equal(jointIds(parsed.layout).size, 0, 'parseLayout itself never adds joints');
  const r = S.migrateLegacyJoints(parsed.layout);
  const back = S.parseLayout(S.serialize(r.layout));
  assert.ok(back.ok);
  assert.deepEqual(back.layout.walls, r.layout.walls);
});

test('jointsRestoredText: the Italian status line of the migration', () => {
  assert.equal(F.jointsRestoredText(36), "Angoli degli stand ricollegati (36 punti d'incontro)");
  assert.equal(F.jointsRestoredText(1), "Angoli degli stand ricollegati (1 punto d'incontro)");
});

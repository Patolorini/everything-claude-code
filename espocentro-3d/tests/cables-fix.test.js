'use strict';

// Review fixes of the power network (2026-11-30): id lookups that survive
// ids such as 'toString' / '__proto__', live cables only into a valid target,
// one CABLE_Y constant, and no duplicated cable cleanup in boards.js.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const P = require(path.join(__dirname, '../js/power.js'));
const W = require(path.join(__dirname, '../js/warnings.js'));

const main = (id, x, z) => ({ id, standId: null, kind: 'main', x, z, rot: 0, w: 0.6, d: 0.3, h: 1.2 });
const stand = (id, x, z, sid) => ({ id, standId: sid || 's1', kind: 'stand', x, z, rot: 0, w: 0.6, d: 0.3, h: 1.2 });
const cable = (id, fromBoardId, fromPort, toBoardId, toPort) => ({ id, fromBoardId, fromPort, toBoardId, toPort });
const layout = (boards, cables) => ({ version: 1, walls: [], boards, cables: cables || [] });
const src = (f) => fs.readFileSync(path.join(__dirname, '../js', f), 'utf8');

test("a stand board with id 'toString' is not powered and is reported unpowered", () => {
  const l = layout([main('m', 4, 19), stand('toString', 6, 8)]);
  assert.deepEqual(P.computePower(l).powered, ['m']);
  assert.equal(P.powerText(l, 'toString'), 'Non alimentato');
  const w = W.powerWarnings(l);
  assert.deepEqual(w, [{ kind: 'unpowered', boardId: 'toString', blocking: false }]);
  assert.equal(W.warningText(w[0]), 'Quadretto non alimentato: toString');
});

test("a cable with id 'toString' survives sanitizeCables", () => {
  const boards = [main('m', 4, 19), stand('a', 6, 8)];
  const cs = [cable('toString', 'm', 0, 'a', 0)];
  assert.deepEqual(P.sanitizeCables(boards, cs), cs);
  // A second cable reusing the id is still dropped.
  const two = [cable('toString', 'm', 0, 'a', 0), cable('toString', 'm', 1, 'b', 0)];
  assert.deepEqual(P.sanitizeCables(boards.concat([stand('b', 9, 8)]), two), [two[0]]);
});

test("a main board with id '__proto__' gets a feeder entry and feeds its cables", () => {
  const l = layout([main('__proto__', 4, 19), stand('a', 6, 8)], [cable('c1', '__proto__', 0, 'a', 0)]);
  const r = P.computePower(l);
  assert.ok(Object.prototype.hasOwnProperty.call(r.feeder, '__proto__'), 'own feeder entry for __proto__');
  assert.equal(r.feeder.a, '__proto__');
  assert.deepEqual(r.powered.slice().sort(), ['__proto__', 'a']);
  assert.deepEqual(r.liveCables, ['c1']);
  assert.equal(P.powerText(l, 'a'), 'Alimentato da __proto__');
  assert.equal(Object.getPrototypeOf(r.feeder), Object.prototype, 'feeder is still a plain object');
});

test("a stand board with id 'constructor' fed by a cable is powered", () => {
  const l = layout([main('m', 4, 19), stand('constructor', 6, 8)], [cable('c1', 'm', 0, 'constructor', 0)]);
  assert.equal(P.computePower(l).feeder.constructor, 'm');
  assert.deepEqual(W.powerWarnings(l), []);
});

test('a cable is live only when its target exists and is not a main board', () => {
  const l = layout([main('m', 4, 19), main('m2', 66, 19), stand('a', 6, 8)],
    [cable('c1', 'm', 0, 'ghost', 0), cable('c2', 'm', 1, 'm2', 0), cable('c3', 'm', 2, 'a', 0)]);
  assert.deepEqual(P.computePower(l).liveCables, ['c3']);
});

test('a cable into a board that is already fed (second path) is still live', () => {
  // Hand-made layout (sanitize would refuse the second input) is out of scope;
  // a loop back into a powered stand board keeps its cable live.
  const l = layout([main('m', 4, 19), stand('a', 6, 8), stand('b', 9, 8)],
    [cable('c1', 'm', 0, 'a', 0), cable('c2', 'a', 0, 'b', 0), cable('c3', 'b', 0, 'a', 0)]);
  assert.deepEqual(P.computePower(l).liveCables.slice().sort(), ['c1', 'c2', 'c3']);
});

test('CABLE_Y is exported once by power.js and stands.js does not define its own', () => {
  assert.equal(P.CABLE_Y, 0.04);
  assert.doesNotMatch(src('stands.js'), /var\s+CABLE_Y\s*=/);
  assert.match(src('stands.js'), /CABLE_Y/);
});

test('power.js header documents the feeder rule (fewest hops, then layout order of the mains)', () => {
  const head = src('power.js').split('(function')[0];
  assert.match(head, /fewest hops/i);
  assert.match(head, /layout order/i);
});

test('boards.js has no second copy of the cable cleanup (removeBoardCables only)', () => {
  assert.doesNotMatch(src('boards.js'), /k\.fromBoardId !== id && k\.toBoardId !== id/);
});

test('power.js lists use the shared powerText helper (no duplicated strings)', () => {
  const browser = src('power.js').split('Browser tool')[1];
  assert.doesNotMatch(browser, /'Fonte \(quadro principale\)'|'Alimentato da '|'Non alimentato'/);
});

test('every lookup keyed by id uses a prototype-free map or hasOwnProperty', () => {
  // The plain-{} patterns flagged by the review.
  assert.doesNotMatch(src('warnings.js'), /var on = \{\};/);
  assert.doesNotMatch(src('stands.js'), /var (on|live|pos) = \{\};/);
  assert.doesNotMatch(src('power.js'), /var (m|out|outs|ins|ids|taken) = \{\};/);
});

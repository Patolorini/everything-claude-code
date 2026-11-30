'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const W = require(path.join(__dirname, '../js/warnings.js'));
const { CONFIG, initialLayout } = require(path.join(__dirname, '../js/config.js'));

const wall = (id, standId, x1, z1, x2, z2) => ({ id, standId, x1, z1, x2, z2 });
// Square stand of side s with its min corner at (x, z): 4 walls.
const square = (sid, x, z, s) => [
  wall(sid + '-w1', sid, x, z, x + s, z),
  wall(sid + '-w2', sid, x + s, z, x + s, z + s),
  wall(sid + '-w3', sid, x + s, z + s, x, z + s),
  wall(sid + '-w4', sid, x, z + s, x, z)
];
const EXIT = { id: 'exit-a', x: 4, z: 0, width: 3, side: 'left' };

// ---- formatMetres ----------------------------------------------------------

test('formatMetres uses a decimal comma and drops trailing zeros without decimals', () => {
  assert.equal(W.formatMetres(1.2), '1,2');
  assert.equal(W.formatMetres(0.85), '0,85');
  assert.equal(W.formatMetres(3), '3');
  assert.equal(W.formatMetres(0.1 + 0.2), '0,3'); // no float drift
});

test('formatMetres with decimals pads to a fixed number of digits', () => {
  assert.equal(W.formatMetres(0.5, 2), '0,50');
  assert.equal(W.formatMetres(1.2, 2), '1,20');
  assert.equal(W.formatMetres(0, 2), '0,00');
});

// ---- displayWarnings ---------------------------------------------------------

test('displayWarnings returns nothing for the initial layout', () => {
  assert.deepEqual(W.displayWarnings(initialLayout().walls, CONFIG.exits, CONFIG.minGap), []);
});

test('displayWarnings reports one gap per stand pair with the smallest distance', () => {
  // Two 2 m squares 0.5 m apart: geometry reports several wall pairs
  // (facing walls at 0.5, the perpendicular ones at their endpoints).
  const walls = square('s1', 10, 5, 2).concat(square('s2', 12.5, 5, 2));
  const out = W.displayWarnings(walls, [], 1.2);
  assert.equal(out.length, 1);
  assert.equal(out[0].kind, 'gap');
  assert.deepEqual(out[0].standIds, ['s1', 's2']);
  assert.equal(out[0].value, 0.5);
  assert.ok(Math.abs(out[0].x - 12.25) < 1e-9, 'marker between the two stands, x=' + out[0].x);
});

test('displayWarnings keeps separate stand pairs separate and sorts gaps by value', () => {
  const walls = square('s1', 10, 5, 2)
    .concat(square('s2', 12.8, 5, 2)) // 0.8 from s1
    .concat(square('s3', 15.1, 5, 2)); // 0.3 from s2, 3.1 from s1
  const out = W.displayWarnings(walls, [], 1.2);
  assert.deepEqual(out.map((w) => [w.kind, w.standIds.join('-'), w.value]), [
    ['gap', 's2-s3', 0.3],
    ['gap', 's1-s2', 0.8]
  ]);
});

test('displayWarnings orders stand ids within a pair independently of wall order', () => {
  const walls = square('s9', 12.5, 5, 2).concat(square('s1', 10, 5, 2));
  assert.deepEqual(W.displayWarnings(walls, [], 1.2)[0].standIds, ['s1', 's9']);
});

test('displayWarnings ignores walls of the same stand and gaps at the threshold', () => {
  const walls = square('s1', 10, 5, 2).concat([wall('s1-w5', 's1', 10.3, 5.3, 11, 5.3)]);
  assert.deepEqual(W.displayWarnings(walls, [], 1.2), []);
  const atThreshold = square('s1', 10, 5, 2).concat(square('s2', 13.2, 5, 2));
  assert.deepEqual(W.displayWarnings(atThreshold, [], 1.2), []);
});

test('displayWarnings reports a blocked exit once, with its id, before the gaps', () => {
  const walls = [wall('a', 's1', 3, 0, 6, 0), wall('b', 's1', 3.5, 0, 3.5, 2)]
    .concat(square('s2', 20, 5, 2), square('s3', 22.4, 5, 2));
  const out = W.displayWarnings(walls, [EXIT, { id: 'exit-b', x: 50, z: 0, width: 3 }], 1.2);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], { kind: 'exit', exitId: 'exit-a', label: 'exit-a', x: 4, z: 0, value: 3 });
  assert.equal(out[1].kind, 'gap');
  assert.equal(out[1].value, 0.4);
});

test('displayWarnings reports a wall in front of an exit (parallel at 0.3 m) as blocked', () => {
  const out = W.displayWarnings([wall('a', 's1', 2.5, 0.3, 5.5, 0.3)], [EXIT], 1.2);
  assert.equal(out.length, 1);
  assert.equal(out[0].kind, 'exit');
  assert.equal(out[0].exitId, 'exit-a');
});

test('displayWarnings never mutates its inputs and tolerates missing arrays', () => {
  const walls = square('s1', 10, 5, 2).concat(square('s2', 12.5, 5, 2));
  const copy = JSON.parse(JSON.stringify(walls));
  W.displayWarnings(walls, [EXIT], 1.2);
  assert.deepEqual(walls, copy);
  assert.deepEqual(W.displayWarnings(undefined, undefined, 1.2), []);
});

// ---- warningText ---------------------------------------------------------------

test('warningText for a blocked exit says "Uscita bloccata" with the Italian exit label', () => {
  assert.equal(W.warningText({ kind: 'exit', exitId: 'exit-left-1', label: 'uscita sinistra in alto', x: 4, z: 0, value: 3 }, 1.2),
    'Uscita bloccata: uscita sinistra in alto');
  // Without a label (e.g. an exit added by hand to CONFIG) the id is shown.
  assert.equal(W.warningText({ kind: 'exit', exitId: 'exit-x', x: 4, z: 0, value: 3 }, 1.2), 'Uscita bloccata: exit-x');
});

test('displayWarnings carries the CONFIG exit label', () => {
  const walls = [wall('a', 's1', 2.5, 0.3, 5.5, 0.3)];
  const out = W.displayWarnings(walls, CONFIG.exits, CONFIG.minGap);
  assert.equal(out.length, 1);
  assert.equal(out[0].exitId, 'exit-left-1');
  assert.equal(W.warningText(out[0], CONFIG.minGap), 'Uscita bloccata: uscita sinistra in alto');
});

test('warningText for a narrow passage says "Passaggio < 1,2 m" with the measured value', () => {
  assert.equal(W.warningText({ kind: 'gap', standIds: ['s3', 's4'], x: 0, z: 0, value: 0.85 }, 1.2),
    'Passaggio < 1,2 m: 0,85 m tra s3 e s4');
  assert.equal(W.warningText({ kind: 'gap', standIds: ['s1', 's2'], x: 0, z: 0, value: 0 }, 1.5),
    'Passaggio < 1,5 m: 0,00 m tra s1 e s2');
});

// ---- power warnings ------------------------------------------------------------

test('powerWarnings lists every unpowered stand board (informational)', () => {
  const P = require(path.join(__dirname, '../js/power.js'));
  const base = initialLayout();
  assert.deepEqual(W.powerWarnings(base), [], 'the initial layout has no stand boards: no lines');
  const sb = (id, x) => ({ id, standId: 's1', kind: 'stand', x, z: 9, rot: 0, w: 0.6, d: 0.3, h: 1.2 });
  let l = Object.assign({}, base, { boards: base.boards.concat([sb('s1-b1', 7), sb('s1-b2', 8)]) });
  l = P.addCable(l, 'main-1', 's1-b1').layout;
  const out = W.powerWarnings(l);
  assert.deepEqual(out, [{ kind: 'unpowered', boardId: 's1-b2', blocking: false }]);
  assert.equal(W.warningText(out[0], CONFIG.minGap), 'Quadretto non alimentato: s1-b2');
  // Blocking warnings (exits, gaps) are unaffected by boards.
  assert.deepEqual(W.displayWarnings(l.walls, CONFIG.exits, CONFIG.minGap), []);
});
